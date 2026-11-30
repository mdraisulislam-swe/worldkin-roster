/** What the attendance review shows, who can open it, and what never appears. Data here is invented. */
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'

const auth = vi.hoisted(() => ({ value: { loading: false, session: null as unknown, isPlatformAdmin: false } }))
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => auth.value }))
vi.mock('../lib/supabase', () => ({ supabase: null, db: () => { throw new Error('no network in tests') } }))

import { RequireAuth, RequirePlatformAdmin } from '../auth/guards'
import { CorrectionsList } from '../components/CorrectionsList'
import type { AttendanceHistory, OwnCorrection, QueueRow, RecordedRow } from '../lib/attendance'
import { AdminAttendancePage, DetailView, QueueTable, RecordsTable } from './AdminAttendancePage'
import routerSource from '../app/router.tsx?raw'
import pageSource from './AdminAttendancePage.tsx?raw'

const noop = () => undefined
const when = { starts_at: '2026-11-20T06:00:00Z', ends_at: '2026-11-20T09:00:00Z', shift_title: 'Packing', shift_id: 's', volunteer_id: 'v', total_count: 1 }
const hist = (p: Partial<AttendanceHistory> = {}): AttendanceHistory => ({ signup: { id: 'g', status: 'attended', recorded_at: null }, shift_hours: 3, rule: 'ok', record: { id: 'r', original_hours: 3, current_hours: 1, verified_at: '2026-11-20T10:00:00Z' }, corrections: [], ...p })
const withTimes = (h: AttendanceHistory, times: { started?: string; completed?: string }) => renderToStaticMarkup(<DetailView h={h} times={times} saving={false} onSave={noop} />)
const detail = (h: AttendanceHistory, saving = false) => renderToStaticMarkup(<DetailView h={h} saving={saving} onSave={noop} />)

describe('access', () => {
  const guard = () => renderToStaticMarkup(<MemoryRouter><RequireAuth><RequirePlatformAdmin><p>ADMIN ONLY</p></RequirePlatformAdmin></RequireAuth></MemoryRouter>)
  it('signed out, volunteers, organization staff and while loading: nothing is shown', () => {
    for (const v of [{ loading: false, session: null, isPlatformAdmin: false }, { loading: false, session: {}, isPlatformAdmin: false }, { loading: true, session: {}, isPlatformAdmin: true }]) {
      auth.value = v
      expect(guard()).not.toContain('ADMIN ONLY')
    }
  })
  it('the platform admin passes the role check and then the code step (AdminCodeGate.test.tsx)', () => { auth.value = { loading: false, session: {}, isPlatformAdmin: true }; expect(guard()).toContain('Checking access'); expect(guard()).not.toContain('ADMIN ONLY') })
  it('the route exists once, inside the guarded admin area', () => {
    const admin = routerSource.slice(routerSource.indexOf("path: 'admin'"), routerSource.indexOf("path: '*'"))
    expect(admin).toContain('<RequireAuth><RequirePlatformAdmin><AdminWorkspace />')
    expect(admin).toContain("{ path: 'attendance', element: <AdminAttendancePage /> }")
    expect(routerSource.split('<AdminAttendancePage />').length).toBe(2)
  })
  it('switched off: no data is requested and nothing can be changed', () => {
    const html = renderToStaticMarkup(<MemoryRouter><AdminAttendancePage /></MemoryRouter>)
    expect(html).toContain('Not switched on yet'); expect(html).not.toMatch(/<form|<button|<select/)
  })
})

describe('lists', () => {
  it('queue: state, suspension note and why it is blocked', () => {
    const rows: QueueRow[] = [{ ...when, signup_id: 'a', volunteer_name: 'Ada', status: 'confirmed', during_suspension: true, rule: 'WK_SHIFT_DURING_SUSPENSION' }, { ...when, signup_id: 'b', volunteer_name: 'Ben', status: 'no_show', during_suspension: false, rule: 'ok' }]
    const html = renderToStaticMarkup(<QueueTable rows={rows} onOpen={noop} />)
    expect(html).toContain('Not recorded'); expect(html).toContain('During a suspension'); expect(html).toContain('after the organization is reinstated'); expect(html).not.toContain('WK_')
  })
  it('recorded: original and corrected hours, corrected and reversed marks', () => {
    const r = (id: string, o: number, c: number): RecordedRow => ({ ...when, signup_id: id, participation_id: id, volunteer_name: id, original_hours: o, current_hours: c, corrections: 0, during_suspension: false, rule: 'ok' })
    const html = renderToStaticMarkup(<RecordsTable rows={[r('a', 3, 3), r('b', 3, 1), r('c', 3, 0)]} onOpen={noop} />)
    expect(html.match(/>Corrected</g)).toHaveLength(1); expect(html.match(/>Reversed</g)).toHaveLength(1)
  })
})

describe('detail', () => {
  it('shows original and corrected hours, and the full history with evidence for the administrator', () => {
    const html = detail(hist({ corrections: [{ id: 'c', seq: 1, kind: 'hours', hours_before: 3, hours_after: 1, previous_recorded_at: null, reason: 'Left early, confirmed', evidence: 'Sheet 12 in folder', created_at: '2026-11-25T10:00:00Z' }] }))
    expect(html).toContain('3 h'); expect(html).toContain('1 h'); expect(html).toContain('3 → 1 h'); expect(html).toContain('Sheet 12 in folder'); expect(html).toContain('administrators only')
  })
  it('recorded: only a correction is offered, never an edit, and hours are not prefilled', () => {
    const html = detail(hist())
    expect(html).toContain('New hours (0 reverses the attendance, up to 3)'); expect(html).not.toContain('Did not attend')
    expect(html).toMatch(/name="hours"/); expect(html).not.toMatch(/name="hours"[^>]*value="[^"]/)
    expect(html).toContain('Reason (the volunteer will see this)'); expect(html).toContain('Supporting evidence (administrators only)')
  })
  it('not recorded: the administrator chooses first', () => {
    const html = detail(hist({ signup: { id: 'g', status: 'confirmed', recorded_at: null }, record: null }))
    expect(html).toContain('Confirm hours'); expect(html).toContain('Did not attend'); expect(html).not.toContain('name="evidence"')
  })
  it('with work times: the recorded time is the limit, not the shift length (wk29)', () => {
    const html = withTimes(hist({ record: { id: 'r', original_hours: 0.5, current_hours: 0.5, verified_at: '2026-11-20T10:00:00Z' } }), { started: '2026-11-20T06:30:00Z', completed: '2026-11-20T07:45:00Z' })
    expect(html).toContain('Recorded work time'); expect(html).toContain('up to 1.25)'); expect(html).toContain('The limit is the recorded work time: 1.25 h.'); expect(html).not.toContain('up to 3)')
    expect(html).toContain('Work started'); expect(html).toContain('Reason (the volunteer will see this)'); expect(html).toContain('Supporting evidence (administrators only)')
  })
  it('longer work than planned: the planned shift stays the limit', () => {
    expect(withTimes(hist(), { started: '2026-11-20T06:00:00Z', completed: '2026-11-20T12:00:00Z' })).toContain('up to 3)')
  })
  it('without both times: what was first verified, or nothing to confirm', () => {
    const old = withTimes(hist({ record: { id: 'r', original_hours: 2, current_hours: 1, verified_at: '2026-11-20T10:00:00Z' } }), { started: '2026-11-20T06:00:00Z' })
    expect(old).toContain('Not recorded'); expect(old).toContain('first verified: 2 h.'); expect(old).toContain('up to 2)')
    const none = withTimes(hist({ signup: { id: 'g', status: 'confirmed', recorded_at: null }, record: null }), {})
    expect(none).not.toContain('Confirm hours'); expect(none).toContain('Hours cannot be confirmed'); expect(none).toContain('Did not attend'); expect(none).not.toContain('name="hours"')
    const wrong = withTimes(hist({ signup: { id: 'g', status: 'no_show', recorded_at: null }, record: null }), {})
    expect(wrong).toContain('Hours cannot be confirmed'); expect(wrong).not.toContain('<form')
  })
  it('work times are not loaded while switched off, and the form waits for them when on', () => {
    expect(pageSource).toContain('queryFn: () => getWorkTimes([signupId]), enabled: WORK_MARKS_LIVE,')
    expect(pageSource).toContain('(!WORK_MARKS_LIVE || times.isSuccess) && <DetailView')
    expect(detail(hist())).not.toContain('Recorded work time')
  })
  it('a no-show can be reversed, and the volunteer sees the reason', () => {
    const html = detail(hist({ signup: { id: 'g', status: 'no_show', recorded_at: null }, record: null }))
    expect(html).toContain('Reverse this no-show'); expect(html).toContain('Reason (the volunteer will see this)')
  })
  it('a blocked shift explains why and offers no form', () => {
    for (const rule of ['WK_SHIFT_DURING_SUSPENSION', 'WK_ATTENDANCE_WINDOW_CLOSED', 'WK_SHIFT_NOT_ENDED', 'WK_ORG_NOT_VERIFIED', 'WK_UNKNOWN']) {
      const html = detail(hist({ rule }))
      expect(html).not.toContain('<form'); expect(html).not.toContain('WK_')
    }
  })
  it('nothing for cancelled or waitlisted sign-ups', () => {
    for (const status of ['cancelled', 'waitlisted']) expect(detail(hist({ signup: { id: 'g', status, recorded_at: null }, record: null }))).not.toContain('<form')
  })
  it('while saving, every control is disabled', () => {
    const html = detail(hist(), true)
    expect(html.match(/<(input|textarea|button)/g)!.length).toBe(html.match(/<(input|textarea|button)[^>]* disabled=""/g)!.length)
  })
  it('a reversed attendance is named as such and can be corrected again', () => {
    const html = detail(hist({ record: { id: 'r', original_hours: 3, current_hours: 0, verified_at: '' } }))
    expect(html).toContain('Attended (reversed)'); expect(html).toContain('<form')
  })
})

describe('volunteer view', () => {
  it('shows changes and reasons, never evidence', () => {
    const item = { id: '1', participation_id: 'p', seq: 1, kind: 'hours', hours_before: 2, hours_after: 0, reason: 'Recorded by mistake', created_at: '2026-11-25T10:00:00Z', evidence: 'PRIVATE EVIDENCE' } as unknown as OwnCorrection
    const html = renderToStaticMarkup(<CorrectionsList items={[item]} />)
    expect(html).toContain('Attendance reversed (2 → 0 h)'); expect(html).toContain('Recorded by mistake'); expect(html).not.toContain('PRIVATE EVIDENCE')
  })
})

describe('source rules', () => {
  it('private history is not kept in the cache, and nothing is stored or logged', () => {
    expect(pageSource.match(/queryKey: \['admin-attendance'/g)).toHaveLength(4 + 1)
    expect(pageSource.match(/gcTime: 0/g)).toHaveLength(4)
    expect(pageSource).not.toMatch(/localStorage|sessionStorage|console\./)
  })
  it('does not enforce or bypass MFA', () => expect(pageSource).not.toMatch(/aal2|is_platform_admin/))
})
