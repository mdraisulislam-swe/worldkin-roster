/** Phase 2: evidence, demo marker, statistics. Switched off: no request may be made. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const calls = vi.hoisted(() => [] as string[])
vi.mock('./supabase', () => ({ supabase: null, db: () => ({ rpc: async (fn: string) => { calls.push(fn); return { data: {}, error: null } }, from: (t: string) => { calls.push(`from ${t}`); throw new Error('no reads') } }) }))
vi.mock('../components/dialog', () => ({ useDialog: () => ({}) }))

import { TRUST_V2_LIVE, checkState, getOrgChecks, recordOrgCheck, renameOrganization, revokeOrgCheck, setOrgDemo, textProblem, type OrgCheck } from './trust'
import { getPlatformStats } from './platform'
import { OrgTrustAdmin } from '../components/OrgTrustAdmin'
import adminPage from '../pages/AdminPage.tsx?raw'

const NOW = Date.UTC(2026, 10, 30, 12)
const c = (p: Partial<OrgCheck>): OrgCheck => ({ id: 'c', kind: 'group_confirmed', evidence: 'Letter seen in documents', expires_on: null, reviewed_at: '2026-11-01T00:00:00Z', revoked_at: null, revoke_reason: null, ...p })
beforeEach(() => { calls.length = 0 })

describe('switched off until wk21 is applied', () => {
  it('no administration request, old statistics, nothing on the admin page', async () => {
    expect(TRUST_V2_LIVE).toBe(false)
    for (const p of [setOrgDemo('o', true, 'reason long enough'), renameOrganization('o', 'Name', 'reason long enough'), recordOrgCheck('o', 'group_confirmed', 'evidence long', null), revokeOrgCheck('c', 'reason long enough')]) await expect(p).rejects.toThrow(/Not available/)
    expect(await getOrgChecks('o')).toEqual([])
    expect(calls).toEqual([])
    await getPlatformStats()
    expect(calls).toEqual(['platform_stats'])
    expect(adminPage).toMatch(/TRUST_V2_LIVE && !memberOf\.has\(o\.id\) && \(\s*<details/)
  })
})

describe('checks', () => {
  it('revoked and expired checks are not current; the last day still counts', () => {
    expect(checkState(c({}), NOW)).toBe('current')
    expect(checkState(c({ expires_on: '2026-11-30' }), NOW)).toBe('current')
    expect(checkState(c({ expires_on: '2026-11-29' }), NOW)).toBe('expired')
    expect(checkState(c({ revoked_at: '2026-11-02T00:00:00Z', expires_on: '2030-01-01' }), NOW)).toBe('revoked')
  })
  it('reason and evidence length', () => {
    for (const bad of ['', '   short ', 'x'.repeat(501)]) expect(textProblem(bad)).toBeTruthy()
    expect(textProblem('long enough')).toBeNull()
  })
  const view = (is_demo: boolean, checks: OrgCheck[]) => {
    const qc = new QueryClient(); qc.setQueryData(['org-checks', 'o'], checks)
    return renderToStaticMarkup(<QueryClientProvider client={qc}><OrgTrustAdmin org={{ id: 'o', name: 'Org', is_demo }} onChanged={() => {}} /></QueryClientProvider>)
  }
  it('shows history, says what is missing, and offers no check for demo organizations', () => {
    expect(view(false, [])).toContain('A first approval needs')
    const html = view(false, [c({}), c({ id: 'd', revoked_at: '2026-11-02T00:00:00Z', revoke_reason: 'Letter was not genuine' })])
    expect(html).toContain('Letter was not genuine'); expect(html.match(/>Revoke</g)).toHaveLength(1)
    expect(view(true, [])).not.toContain('Record check'); expect(view(true, [])).toContain('Remove demo marker')
  })
})
