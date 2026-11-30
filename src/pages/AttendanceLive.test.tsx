/** The volunteer and staff pages with the wk17 switch ON (mocked), rendered from cached data. No network. */
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactElement } from 'react'

const ctx = vi.hoisted(() => ({ auth: {} as Record<string, unknown> }))
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ctx.auth }))
vi.mock('../lib/supabase', () => ({ supabase: null, db: () => { throw new Error('no network in tests') } }))
vi.mock('../components/dialog', () => ({ useDialog: () => ({ confirm: vi.fn(), prompt: vi.fn() }) }))
vi.mock('../lib/attendance', async (orig) => {
  const m = await orig<typeof import('../lib/attendance')>()
  return { ...m, ATTENDANCE_V2_LIVE: true, staffLimited: (a: Parameters<typeof m.staffLimited>[0], b: string) => m.staffLimited(a, b, true) }
})

import { ADMIN_NAV } from '../lib/nav'
import { OrgApplicationsPage } from './OrgPlatformPages'
import { RecordPage } from './RecordPage'
import { ShiftManagePage } from './ShiftManagePage'
import { CertificatePage } from './VolunteerPages'

const ORG = '11111111-2222-3333-4444-555555555555'
function render(el: ReactElement, path: string, url: string, data: [unknown[], unknown][], status = 'verified') {
  ctx.auth = { session: { user: { id: 'u' } }, profile: { full_name: 'Vera' }, memberships: [{ org_id: ORG, role: 'org_admin', organization: { name: 'Org A', slug: 'a', status } }], roleIn: () => 'org_admin' }
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  for (const [k, v] of data) qc.setQueryData(k, v)
  return { html: renderToStaticMarkup(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[url]}><Routes><Route path={path} element={el} /></Routes></MemoryRouter></QueryClientProvider>), qc }
}
const rec = { id: 'r1', hours: 1.5, original_hours: 3, corrected: true, verified_at: '2026-11-20T10:00:00Z', note: null, organizations: { name: 'Org A' }, shifts: { starts_at: '2026-11-20T06:00:00Z', ends_at: '2026-11-20T09:00:00Z', opportunities: { title: 'Packing', cause: 'humanitarian', compensation_type: 'voluntary' } } }
const part = { participation_id: 'r1', shift_id: 's', shift_title: null, starts_at: rec.shifts.starts_at, ends_at: rec.shifts.ends_at, opportunity_id: 'o', opportunity_title: 'Packing', cause: 'humanitarian', org_id: ORG, org_name: 'Org A', hours: 1.5, verified_at: rec.verified_at, feedback_id: null, feedback_rating: null }
const impact = { verified_hours: 1.5, shifts_attended: 1, upcoming_confirmed: 0, waitlisted: 0, organizations_helped: 1, hours_by_cause: [] }
const corr = [{ id: 'c', participation_id: 'r1', seq: 1, kind: 'hours', hours_before: 3, hours_after: 1.5, reason: 'Left early, told the team', created_at: '2026-11-25T10:00:00Z', evidence: 'PRIVATE EVIDENCE' }]

describe('switch on', () => {
  it('the menu shows attendance review', () => expect(ADMIN_NAV.some((n) => n.to === '/admin/attendance')).toBe(true))

  it('experience record: corrected hours everywhere, the original named once, the reason, never evidence', () => {
    const { html } = render(<RecordPage />, '/me/record', '/me/record', [[['my-record', 'u'], [rec]], [['my-impact', 'u'], impact], [['my-corrections', 'u'], corr], [['my-participation'], [part]]])
    expect(html).toContain('Corrected (originally 3 h)')
    expect(html).toContain('Left early, told the team')
    expect(html).toContain('or a Worldkin administrator')
    expect(html).not.toContain('PRIVATE EVIDENCE')
    expect(html.match(/>1\.5</g)!.length).toBeGreaterThanOrEqual(3) // total, experience line, session row
    expect(html).not.toMatch(/>3<\/(td|span)>/)
  })
  it('a reversed attendance leaves the record and the certificate list, but the correction stays visible', () => {
    const { html } = render(<RecordPage />, '/me/record', '/me/record', [[['my-record', 'u'], []], [['my-impact', 'u'], { ...impact, verified_hours: 0, shifts_attended: 0 }], [['my-corrections', 'u'], [{ ...corr[0], hours_before: 1.5, hours_after: 0 }]], [['my-participation'], []]])
    expect(html).toContain('No verified hours yet'); expect(html).toContain('Attendance reversed (1.5 → 0 h)'); expect(html).not.toContain('Packing')
  })
  it('certificate: corrected hours and an accurate statement', () => {
    const { html } = render(<CertificatePage />, '/me/certificate/:id', '/me/certificate/r1', [[['my-participation'], [part]]])
    expect(html).toContain('1.5 verified hours'); expect(html).toContain('or a Worldkin administrator')
  })
  it('certificate of a reversed attendance is not available', () => {
    expect(render(<CertificatePage />, '/me/certificate/:id', '/me/certificate/r1', [[['my-participation'], []]]).html).toContain('Certificate not available')
  })

  const roster = [{ signup_id: 'g', volunteer_id: 'v', full_name: 'Vera', skills: [], status: 'attended', waitlist_position: null, joined_at: rec.verified_at, hours: null }]
  const shift = { id: 's', title: 'Morning', starts_at: rec.shifts.starts_at, ends_at: rec.shifts.ends_at, status: 'scheduled', capacity: 5, waitlist_limit: 0, opportunity_id: 'o', opportunities: { title: 'Packing' }, cancelled_reason: null }
  it('staff see that an attendance was reversed, without the reason', () => {
    const { html } = render(<ShiftManagePage />, '/org/:orgId/shifts/:shiftId', `/org/${ORG}/shifts/s`, [[['shift', 's'], shift], [['roster', 's'], roster]])
    expect(html).toContain('reversed by Worldkin'); expect(html).not.toContain('Left early')
  })
  it('suspended organization: the roster is explained, and nothing is requested', () => {
    const { html, qc } = render(<ShiftManagePage />, '/org/:orgId/shifts/:shiftId', `/org/${ORG}/shifts/s`, [[['shift', 's'], shift]], 'suspended')
    expect(html).toContain('This organization is suspended'); expect(html).not.toContain('Loading roster'); expect(html).not.toContain('Present')
    expect(qc.getQueryState(['roster', 's'])?.fetchStatus ?? 'idle').toBe('idle')
  })
  it('suspended organization: applicants are explained and hidden', () => {
    const { html } = render(<OrgApplicationsPage />, '/org/:orgId/applications', `/org/${ORG}/applications`, [[['org-opps', ORG], []], [['org-applications', ORG, undefined, undefined], [{ applicant_name: 'SOMEONE' }]]], 'suspended')
    expect(html).toContain('This organization is suspended'); expect(html).not.toContain('SOMEONE')
  })
})
