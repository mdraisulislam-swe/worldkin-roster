/**
 * Sign-out and recovery against the REAL supabase-js client with a fake server
 * (no network, no real account). Guards audit items A4, A5 and A7.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createClient } from '@supabase/supabase-js'
import { ifStillCurrent, leftUser, signOutSafely } from '../lib/session'
import { recovery, trackRecovery } from '../lib/recovery'

const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/=+$/, '').replaceAll('+', '-').replaceAll('/', '_')
const token = (sub: string) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, exp: Math.floor(Date.now() / 1000) + 3600 })}.c2ln`
const user = (id: string) => ({ id, aud: 'authenticated', email: `${id}@example.org`, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' })
const session = (id: string) => ({ access_token: token(id), refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: user(id) })

type Reply = number | 'offline'
function client(logout: Reply, start: string | null, linkUser = 'u1') {
  const store = new Map<string, string>()
  if (start) store.set('k', JSON.stringify(session(start)))
  const scopes: string[] = []
  const fakeFetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.includes('/logout')) {
      scopes.push(new URL(url).searchParams.get('scope') ?? '')
      if (logout === 'offline') throw new TypeError('Failed to fetch')
      return new Response(logout === 204 ? null : '{"message":"x"}', { status: logout })
    }
    if (url.includes('/user')) return Response.json(user(linkUser))
    throw new Error(`unexpected request ${new URL(url).pathname}`)
  }) as typeof fetch
  const c = createClient('http://fake.test', 'sb_fake', {
    auth: {
      storageKey: 'k', autoRefreshToken: false, detectSessionInUrl: true, persistSession: true,
      storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) },
    },
    global: { fetch: fakeFetch },
  })
  return { c, store, scopes }
}

describe('sign-out result (A4, A5)', () => {
  it('the library really does keep the session when the plain call fails', async () => {
    const { c, store } = client(500, 'u1')
    const { error } = await c.auth.signOut()
    expect(error).toBeTruthy()
    expect(store.has('k')).toBe(true)
  })
  it('accepted: ends every session with one request', async () => {
    const { c, store, scopes } = client(204, 'u1')
    expect(await signOutSafely(c.auth)).toBe('everywhere')
    expect(scopes).toEqual(['global'])
    expect(store.has('k')).toBe(false)
  })
  for (const reply of [500, 429, 'offline'] as Reply[]) {
    it(`server says ${reply}: this device is signed out and the result says so`, async () => {
      const { c, store, scopes } = client(reply, 'u1')
      const events: string[] = []
      c.auth.onAuthStateChange((e) => { events.push(e) })
      expect(await signOutSafely(c.auth)).toBe('this-device')
      expect(store.has('k')).toBe(false)
      expect(scopes).toEqual(['global', 'local'])
      expect(events).toContain('SIGNED_OUT')
    })
  }
  it('a thrown error is handled like a returned one', async () => {
    const signOut = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce({ error: null })
    expect(await signOutSafely({ signOut, getSession: async () => ({ data: { session: null } }) })).toBe('this-device')
    expect(signOut.mock.calls.map((a) => a[0].scope)).toEqual(['global', 'local'])
  })
  it('never claims success while a session remains, or when that cannot be checked', async () => {
    const signOut = async () => ({ error: null })
    expect(await signOutSafely({ signOut, getSession: async () => ({ data: { session: {} } }) })).toBe('failed')
    expect(await signOutSafely({ signOut, getSession: async () => { throw new Error('x') } })).toBe('failed')
  })
})

describe('who left (A6)', () => {
  it('sign-out and switching person count; sign-in, refresh and staying signed out do not', () => {
    expect(leftUser('a', null)).toBe(true)
    expect(leftUser('a', 'b')).toBe(true)
    expect(leftUser(null, 'a')).toBe(false)
    expect(leftUser('a', 'a')).toBe(false)
    expect(leftUser(null, null)).toBe(false)
  })
})

describe('late profile load (A13)', () => {
  const late = async (after: string | null, fail = false) => {
    let current: string | null = 'a'
    let finish = () => {}
    const work = new Promise<string>((ok, bad) => { finish = () => (fail ? bad(new Error('x')) : ok('data of a')) })
    const result = ifStillCurrent('a', () => current, work)
    current = after
    finish()
    return result
  }
  it('is used while the same person is signed in', async () => expect(await late('a')).toBe('data of a'))
  it('is ignored after sign-out', async () => expect(await late(null)).toBeNull())
  it('is ignored after another person signs in', async () => expect(await late('b')).toBeNull())
  it('a failure is reported only to the person it belongs to', async () => {
    await expect(late('a', true)).rejects.toThrow('x')
    expect(await late('b', true)).toBeNull()
  })
})

describe('recovery link only (A7)', () => {
  afterEach(() => { recovery.clear(); vi.unstubAllGlobals() })
  const browser = (hash: string) => {
    const href = `http://localhost/auth/reset${hash}`
    vi.stubGlobal('window', { location: new URL(href), addEventListener: () => {}, removeEventListener: () => {}, history: { replaceState: () => {}, state: null } })
    vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} })
  }
  const settle = async (c: ReturnType<typeof client>['c']) => { await c.auth.getSession(); await new Promise((r) => setTimeout(r, 30)) }
  const link = (type: string, id: string) => `#access_token=${token(id)}&refresh_token=r&expires_in=3600&token_type=bearer&type=${type}`

  it('a recovery link unlocks the form for that person', async () => {
    browser(link('recovery', 'u1'))
    const { c } = client(204, null)
    trackRecovery(c.auth)
    await settle(c)
    expect(recovery.userId()).toBe('u1')
  })
  it('an ordinary stored session does not', async () => {
    browser('')
    const { c } = client(204, 'u1')
    trackRecovery(c.auth)
    await settle(c)
    expect(recovery.userId()).toBeNull()
  })
  it('a sign-up confirmation link does not', async () => {
    browser(link('signup', 'u1'))
    const { c } = client(204, null)
    trackRecovery(c.auth)
    await settle(c)
    expect((await c.auth.getSession()).data.session).not.toBeNull()
    expect(recovery.userId()).toBeNull()
  })
  it('an expired link keeps the old session but does not unlock it', async () => {
    browser('#error=access_denied&error_code=otp_expired&type=recovery')
    const { c } = client(204, 'u1')
    trackRecovery(c.auth)
    await settle(c)
    expect((await c.auth.getSession()).data.session).not.toBeNull()
    expect(recovery.userId()).toBeNull()
  })
  it('signing out or another person signing in locks it again; a refresh does not', () => {
    let emit: (e: string, s: { user: { id: string } } | null) => void = () => {}
    trackRecovery({ onAuthStateChange: (cb) => { emit = cb } })
    const s = (id: string) => ({ user: { id } })
    emit('PASSWORD_RECOVERY', s('u1')); emit('TOKEN_REFRESHED', s('u1')); emit('SIGNED_IN', s('u1'))
    expect(recovery.userId()).toBe('u1')
    emit('SIGNED_IN', s('u2'))
    expect(recovery.userId()).toBeNull()
    emit('PASSWORD_RECOVERY', s('u1')); emit('SIGNED_OUT', null)
    expect(recovery.userId()).toBeNull()
  })
})
