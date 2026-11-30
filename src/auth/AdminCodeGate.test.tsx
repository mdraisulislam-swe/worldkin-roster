/** Who is asked for an administrator code, and what opens. Mocked Supabase Auth; tokens and ids are invented. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router'

const auth = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))
const server = vi.hoisted(() => ({ listFactors: vi.fn(), getAuthenticatorAssuranceLevel: vi.fn(), rpc: vi.fn() }))
vi.mock('./AuthProvider', () => ({ useAuth: () => auth.value }))
vi.mock('../lib/supabase', () => ({ supabase: null, db: () => ({ auth: { mfa: server }, rpc: server.rpc }) }))

import { RequireAuth, RequireOrgRole, RequirePlatformAdmin } from './guards'
import { adminReturnPath, adminStep, checkAdminStep, gateKey, tokenLevel, MFA_INITIAL, type MfaStatus } from '../lib/mfa'
import { SecurityView } from '../pages/AdminSecurityPage'
import gateSource from './AdminCodeGate.tsx?raw'

const b64 = (o: unknown) => btoa(JSON.stringify(o)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
const token = (aal: unknown, sub = 'u1') => `${b64({ alg: 'HS256' })}.${b64({ sub, aal })}.sig`
const session = (id: string, aal: unknown = 'aal1') => ({ user: { id }, access_token: token(aal, id) })
const totp = { id: 'f', name: 'Authenticator 1', type: 'totp', createdAt: '2026-11-30T00:00:00Z' }
const st = (p: Partial<MfaStatus>): MfaStatus => ({ level: 'aal1', verified: [], pendingTotpIds: [], unexpectedPending: [], ...p })
const given = (level: string | null, factors: { status: string; factor_type?: string }[], serverAllows: boolean | null) => {
  server.listFactors.mockResolvedValue({ data: { all: factors.map((f, i) => ({ id: `f${i}`, factor_type: 'totp', friendly_name: 'A', created_at: '', ...f })) }, error: null })
  server.getAuthenticatorAssuranceLevel.mockResolvedValue({ data: { currentLevel: level }, error: null })
  server.rpc.mockResolvedValue({ data: serverAllows, error: null })
}
const ORG = '11111111-2222-4333-8444-555555555555'
const render = (path: string, value: Record<string, unknown>) => {
  auth.value = { loading: false, isPlatformAdmin: false, roleIn: () => null, ...value }
  return renderToStaticMarkup(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="admin/*" element={<RequireAuth><RequirePlatformAdmin><p>PAGE</p></RequirePlatformAdmin></RequireAuth>} />
    <Route path="org/:orgId" element={<RequireAuth><RequireOrgRole><p>PAGE</p></RequireOrgRole></RequireAuth>} />
    <Route path="*" element={<p>OTHER</p>} />
  </Routes></MemoryRouter>)
}
beforeEach(() => Object.values(server).forEach((f) => f.mockReset()))

describe('what an administrator must do', () => {
  it.each([
    ['password only, nothing set up, not enforced yet: opens (first set-up stays possible)', st({}), true, 'ok'],
    ['password only, nothing set up, enforced: set up', st({}), false, 'enroll'],
    ['password only, authenticator verified: code, enforced or not', st({ verified: [totp] }), true, 'code'],
    ['password only, authenticator verified, enforced: code', st({ verified: [totp] }), false, 'code'],
    ['unfinished set-up counts as none', st({ pendingTotpIds: ['x'] }), false, 'enroll'],
    ['an unexpected other factor does not open it', st({ verified: [{ ...totp, type: 'phone' }] }), false, 'enroll'],
    ['code accepted and the server agrees: opens', st({ level: 'aal2', verified: [totp] }), true, 'ok'],
    ['code accepted but the server refuses: closed', st({ level: 'aal2', verified: [totp] }), false, 'denied'],
  ] as const)('%s', (_, status, serverAllows, step) => expect(adminStep(status, serverAllows)).toBe(step))

  it('asks Supabase Auth and the database', async () => {
    given('aal1', [{ status: 'verified' }], true); expect(await checkAdminStep()).toBe('code')
    given('aal2', [{ status: 'verified' }], true); expect(await checkAdminStep()).toBe('ok')
    given('aal2', [{ status: 'verified' }], false); expect(await checkAdminStep()).toBe('denied')
    given('aal1', [{ status: 'unverified' }], false); expect(await checkAdminStep()).toBe('enroll')
    given(null, [{ status: 'verified' }], null); expect(await checkAdminStep()).toBe('code')
    expect(server.rpc).toHaveBeenCalledWith('is_platform_admin')
  })
  it('an expired or ended session, a network failure or a database error is an error, never access', async () => {
    given('aal2', [{ status: 'verified' }], true)
    server.listFactors.mockResolvedValue({ data: null, error: { name: 'AuthApiError', status: 403, code: 'session_not_found', message: 'raw' } })
    await expect(checkAdminStep()).rejects.toBeInstanceOf(Error)
    given('aal2', [{ status: 'verified' }], true); server.getAuthenticatorAssuranceLevel.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(checkAdminStep()).rejects.toMatchObject({ code: 'NETWORK' })
    given('aal2', [{ status: 'verified' }], true); server.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST301', message: 'JWT expired' } })
    await expect(checkAdminStep()).rejects.toBeInstanceOf(Error)
    given('aal2', [{ status: 'verified' }], true); server.rpc.mockRejectedValue(new Error('x'))
    await expect(checkAdminStep()).rejects.toBeInstanceOf(Error)
  })
})

describe('session level and account switching', () => {
  it('only a written aal2 counts; anything else is password only', () => {
    expect(tokenLevel(token('aal2'))).toBe('aal2')
    for (const t of [token('aal1'), token('AAL2'), token(undefined), token(['aal2']), 'a.b.c', 'x', '', undefined]) expect(tokenLevel(t)).toBe('aal1')
  })
  it('the answer is bound to the person and the level; a token refresh keeps it', () => {
    expect(gateKey(session('a', 'aal2'))).not.toBe(gateKey(session('b', 'aal2')))
    expect(gateKey(session('a', 'aal1'))).not.toBe(gateKey(session('a', 'aal2')))
    expect(gateKey(session('a', 'aal2'))).toBe(gateKey({ ...session('a', 'aal2'), access_token: token('aal2', 'a') }))
    expect(gateKey(null)).not.toBe(gateKey(session('a')))
  })
  it('a different key, an unanswered check or a failure never shows the page', () => {
    expect(gateSource).toContain('if (!result || result.key !== key) return <LoadingState')
    expect(gateSource.indexOf("'error' in result")).toBeLessThan(gateSource.indexOf("=== 'ok'"))
    expect(gateSource).not.toMatch(/localStorage|sessionStorage|useQuery|console\./)
  })
})

describe('who is asked', () => {
  it('administrator pages: nothing is shown before the answer', () => {
    for (const p of ['/admin', '/admin/users', '/admin/security/x', '/ADMIN/users']) expect(render(p, { session: session('a'), isPlatformAdmin: true })).toContain('Checking access')
  })
  it('the code page itself is reachable', () => expect(render('/admin/security', { session: session('a'), isPlatformAdmin: true })).toContain('PAGE'))
  it('volunteers and organization staff are refused as before, without a code step', () => {
    for (const p of ['/admin', '/admin/security']) {
      const html = render(p, { session: session('v') })
      expect(html).toContain('Platform administrators only')
      expect(html).not.toContain('PAGE')
    }
  })
  it('organization members are never asked, also when they are platform administrators', () => {
    for (const isPlatformAdmin of [false, true]) expect(render(`/org/${ORG}`, { session: session('o'), isPlatformAdmin, roleIn: () => 'coordinator' })).toContain('PAGE')
  })
  it('a platform administrator opening an organization they do not belong to is asked', () => {
    const html = render(`/org/${ORG}`, { session: session('a'), isPlatformAdmin: true })
    expect(html).toContain('Checking access'); expect(html).not.toContain('PAGE')
  })
  it('others are refused there; signed-out visitors see nothing', () => {
    expect(render(`/org/${ORG}`, { session: session('v') })).toContain('not a member')
    for (const p of ['/admin', '/admin/security', `/org/${ORG}`]) expect(render(p, { session: null, isPlatformAdmin: true })).not.toContain('PAGE')
  })
})

describe('coming back after the code', () => {
  it('only administrator and organization pages of this site', () => {
    for (const ok of ['/admin', '/admin/users', '/admin/audit?page=2', `/org/${ORG}/settings`]) expect(adminReturnPath(ok)).toBe(ok)
    for (const bad of [null, '', '/me', '/adminx', '//evil.example', '/\t/evil.example', '/admin//evil.example', '/admin/../../x', '/admin\\evil', 'https://evil.example', '/admin/security', '/admin/security?next=/admin', '/admin#x', `/admin/${'a'.repeat(400)}`]) expect(adminReturnPath(bad)).toBe('/admin')
  })
  const view = (status: MfaStatus, enrollment: { factorId: string; qr: string; key: string } | null = null) => renderToStaticMarkup(<MemoryRouter>
    <SecurityView state={{ ...MFA_INITIAL, status, enrollment }} returnTo="/admin/users" onReload={() => {}} onStart={() => {}} onCancel={() => {}} onVerify={() => {}} /></MemoryRouter>)
  it('Continue appears only after the code was accepted', () => {
    expect(view(st({ verified: [totp] }))).not.toContain('href="/admin/users"')
    expect(view(st({ verified: [totp] }))).toContain('Enter a code to open')
    expect(view(st({}))).toContain('Set up an authenticator app to open')
    expect(view(st({ level: 'aal2', verified: [totp] }))).toContain('href="/admin/users"')
    expect(view(st({ level: 'aal2', verified: [totp] }), { factorId: 'n', qr: 'data:,', key: 'K' })).not.toContain('href="/admin/users"')
  })
})
