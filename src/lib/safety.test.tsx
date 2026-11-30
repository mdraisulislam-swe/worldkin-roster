/** Phase 2: reports, blocking, appeals. Switched off: nothing is shown and no request may be made. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const calls = vi.hoisted(() => [] as string[])
const me = vi.hoisted(() => ({ role: 'coordinator' as string }))
vi.mock('./supabase', () => ({ supabase: null, db: () => { calls.push('db'); throw new Error('no network') } }))
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ session: { user: { id: 'u1' } }, profile: { suspended_at: null }, memberships: [], roleIn: () => me.role }) }))
vi.mock('../components/dialog', () => ({ useDialog: () => ({}) }))

import * as safety from './safety'
import { ApplicantSafety, MySafety, OrgOfferBlock } from '../components/SafetyPanels'
import { AdminSafetyPage } from '../pages/AdminSafetyPage'
import { ADMIN_NAV } from './nav'
import volunteerPages from '../pages/VolunteerPages.tsx?raw'
import orgPages from '../pages/OrgPlatformPages.tsx?raw'
import publicPages from '../pages/OrganizationsPages.tsx?raw'

beforeEach(() => { calls.length = 0; me.role = 'coordinator' })
const html = (el: React.ReactNode, data: [unknown[], unknown][] = []) => {
  const qc = new QueryClient(); data.forEach(([k, v]) => qc.setQueryData(k, v))
  return renderToStaticMarkup(<QueryClientProvider client={qc}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>)
}

describe('switched off until wk22 is applied', () => {
  it('every function refuses or returns nothing, without a request', async () => {
    expect(safety.SAFETY_V2_LIVE).toBe(false)
    for (const p of [safety.setOrgBlock('o', true), safety.setVolunteerBlock('o', 'v', true, 'r'), safety.submitPersonReport('v', 'o', 'safety', 'x'), safety.submitAppeal('account_suspension', 'u1', 'x'), safety.getAdminReports(), safety.handleReport('r', 'resolved', 'n'), safety.decideAppeal('a', true, 'x')]) await expect(p).rejects.toThrow(/Not available/)
    for (const p of [safety.getMyAppeals('u'), safety.getAllAppeals(), safety.getMyReports('u'), safety.getMyOrgBlocks('u'), safety.getVolunteerBlocks('o'), safety.getMyHiddenFeedback('u')]) expect(await p).toEqual([])
    expect(calls).toEqual([])
  })
  it('the screens are only reachable behind the switch', () => {
    expect(volunteerPages).toContain('{SAFETY_V2_LIVE && <MySafety />}')
    expect(orgPages).toContain('{SAFETY_V2_LIVE && <ApplicantSafety ')
    expect(publicPages).toContain('{SAFETY_V2_LIVE && <OrgOfferBlock ')
    expect(html(<AdminSafetyPage />)).toContain('Not switched on yet')
    expect(ADMIN_NAV.map((n) => n.to)).not.toContain('/admin/safety')
  })
})

describe('what can be appealed', () => {
  const org = (status: string, role = 'org_admin') => ({ org_id: status, role, organization: { name: 'Org', status } })
  it('only own decisions that are in force', () => {
    const o = safety.appealOptions({ userId: 'u1', suspendedAt: '2026-11-01', orgs: [org('rejected'), org('suspended'), org('verified'), org('pending'), org('rejected', 'coordinator'), { org_id: 'x', role: 'org_admin', organization: null }], hiddenFeedback: [{ id: 'f' }] })
    expect(o.map((x) => `${x.kind}:${x.target}`)).toEqual(['account_suspension:u1', 'organization_rejected:rejected', 'organization_suspended:suspended', 'feedback_hidden:f'])
    expect(safety.appealOptions({ userId: 'u1', suspendedAt: null, orgs: [], hiddenFeedback: [] })).toEqual([])
  })
  it('lengths', () => {
    expect(safety.lengthProblem('  short  ', 20, 2000)).toMatch(/at least 20/); expect(safety.lengthProblem('x'.repeat(2001), 20, 2000)).toMatch(/At most/); expect(safety.lengthProblem('x'.repeat(20), 20, 2000)).toBeNull()
  })
})

describe('screens', () => {
  const mine: [unknown[], unknown][] = [[['my-appeals', 'u1'], [{ id: 'a', kind: 'account_suspension', target_id: 'u1', decided_on: '', statement: 's', status: 'declined', answer: 'Reviewed again', answered_at: '', created_at: '2026-11-30T00:00:00Z' }]], [['my-person-reports', 'u1'], []], [['my-org-blocks', 'u1'], [{ org_id: 'o', organizations: { name: 'Org', slug: 'org' } }]], [['my-hidden-feedback', 'u1'], []]]
  it('shows own answers and blocks; no appeal form without a decision', () => {
    const h = html(<MySafety />, mine)
    expect(h).toContain('Reviewed again'); expect(h).toContain('Allow offers'); expect(h).not.toContain('Send appeal')
    expect(html(<MySafety />)).toContain('Loading appeals')
  })
  it('a coordinator can report but not block; an admin can do both', () => {
    const data: [unknown[], unknown][] = [[['volunteer-blocks', 'o'], []]]
    expect(html(<ApplicantSafety orgId="o" volunteerId="v" name="V" />, data)).not.toContain('Stop new applications')
    me.role = 'org_admin'
    const h = html(<ApplicantSafety orgId="o" volunteerId="v" name="V" />, data)
    expect(h).toContain('Report privately'); expect(h).toContain('Stop new applications')
  })
  it('the offer button follows the own block list', () => {
    expect(html(<OrgOfferBlock orgId="o" />, mine)).toContain('Allow offers')
    expect(html(<OrgOfferBlock orgId="other" />, mine)).toContain('Stop offers from this organization')
  })
})
