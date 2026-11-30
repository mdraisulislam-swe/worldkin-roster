/** What each state shows, and who can open the page. Keys here are invented. */
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'

const auth = vi.hoisted(() => ({ value: { loading: false, session: null as unknown, isPlatformAdmin: false } }))
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => auth.value }))
vi.mock('../lib/supabase', () => ({ supabase: null, db: () => { throw new Error('no network in tests') } }))

import { RequireAuth, RequirePlatformAdmin } from '../auth/guards'
import { MFA_INITIAL, type MfaState, type MfaStatus } from '../lib/mfa'
import { SecurityView } from './AdminSecurityPage'
import pageSource from './AdminSecurityPage.tsx?raw'
import libSource from '../lib/mfa.ts?raw'
import routerSource from '../app/router.tsx?raw'

const noop = () => undefined
const f = (id: string, name: string, type = 'totp') => ({ id, name, type, createdAt: '2026-11-30T00:00:00Z' })
const st = (p: Partial<MfaStatus>): MfaStatus => ({ level: 'aal1', verified: [], pendingTotpIds: [], unexpectedPending: [], ...p })
const view = (p: Partial<MfaState>) => renderToStaticMarkup(<SecurityView state={{ ...MFA_INITIAL, ...p }} onReload={noop} onStart={noop} onCancel={noop} onVerify={noop} />)
const enrollment = { factorId: 'n', qr: 'data:image/svg+xml;utf-8,<svg/>', key: 'INVENTEDKEY' }

describe('access', () => {
  const guard = () => renderToStaticMarkup(<MemoryRouter initialEntries={['/admin/security']}><RequireAuth><RequirePlatformAdmin><p>ADMIN ONLY</p></RequirePlatformAdmin></RequireAuth></MemoryRouter>)
  it('signed out, non-admins and while loading: nothing is shown', () => {
    for (const v of [{ loading: false, session: null, isPlatformAdmin: false }, { loading: false, session: {}, isPlatformAdmin: false }, { loading: true, session: {}, isPlatformAdmin: true }]) {
      auth.value = v
      expect(guard()).not.toContain('ADMIN ONLY')
    }
  })
  it('the platform admin is allowed', () => {
    auth.value = { loading: false, session: {}, isPlatformAdmin: true }
    expect(guard()).toContain('ADMIN ONLY')
  })
  it('the route exists only inside the guarded admin area', () => {
    const admin = routerSource.slice(routerSource.indexOf("path: 'admin'"), routerSource.indexOf("path: '*'"))
    expect(admin).toContain('<RequireAuth><RequirePlatformAdmin><AdminWorkspace />')
    expect(admin).toContain("{ path: 'security', element: <AdminSecurityPage /> }")
    expect(routerSource.split('<AdminSecurityPage />').length).toBe(2)
  })
})

describe('states', () => {
  it('loading and load failure never look like "no authenticators"', () => {
    for (const html of [view({}), view({ loadError: 'Network problem' })]) {
      expect(html).not.toContain('Set up an authenticator')
      expect(html).not.toContain('None yet')
    }
  })
  it('none yet: offers setup and says a code is not required', () => {
    const html = view({ status: st({}) })
    expect(html).toContain('Set up an authenticator app')
    expect(html).toContain('does not require a code yet')
  })
  it('enrolling: QR and cancel; the key is hidden until asked for', () => {
    const html = view({ status: st({}), enrollment })
    expect(html).toContain('alt="QR code')
    expect(html).toContain('>Cancel</button>')
    expect(html).toContain('Show the setup key')
    expect(html).not.toContain('INVENTEDKEY')
  })
  it('wrong code while enrolling: error shown, enrolment stays open', () => {
    const html = view({ status: st({}), enrollment, error: 'That code is not correct.' })
    expect(html).toContain('That code is not correct.')
    expect(html).toContain('alt="QR code')
  })
  it('has one, password-only session: a code is asked for and adding another is not offered', () => {
    const html = view({ status: st({ verified: [f('a', 'Authenticator 1')] }) })
    expect(html).toContain('Enter a code')
    expect(html).not.toContain('Add another authenticator')
  })
  it('two authenticators: the admin can choose which one', () => {
    expect(view({ status: st({ verified: [f('a', 'Authenticator 1'), f('b', 'Authenticator 2')] }) }).match(/type="radio"/g)).toHaveLength(2)
  })
  it('code accepted: offers a second one', () => {
    const html = view({ status: st({ level: 'aal2', verified: [f('a', 'Authenticator 1')] }) })
    expect(html).toContain('Add another authenticator')
    expect(html).toContain('password and code')
    expect(html).not.toContain('Enter a code')
  })
  it('an unfinished factor of another type raises a warning', () => {
    expect(view({ status: st({ unexpectedPending: [f('p', 'x', 'phone')] }) })).toContain('unfinished phone factor')
  })
})

describe('handling of secrets', () => {
  it('no storage, logging, query cache or URL use in the MFA code; the provisioning URI is never read', () => {
    for (const src of [pageSource, libSource]) {
      const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
      expect(code.length).toBeGreaterThan(1000)
      expect(code).not.toMatch(/console\.|localStorage|sessionStorage|useQuery|queryClient|location\.|navigate\(|\.uri\b|otpauth/)
    }
  })
  it('the router does not enforce MFA', () => expect(routerSource).not.toMatch(/aal2|getMfaStatus/))
})
