/** Corrected hours, form rules, calls and messages for attendance review (wk17). No network. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), selected: [] as string[], results: {} as Record<string, { data: unknown; error: unknown }> }))
vi.mock('./supabase', () => ({ supabase: null, db: () => ({ rpc: api.rpc, from: api.from }) }))

import {
  ATTENDANCE_V2_LIVE, actionErrors, actionSummary, allowedKinds, correctAttendance, getAttendanceHistory, getAttendanceQueue, getMyCorrections,
  mergeCorrected, parseHours, resolveAttendance, ruleText, staffLimited, toAttendanceError,
} from './attendance'
import { getMyRecord } from './api'
import { summarizeExperience, type RecordRow } from './dashboard'
import { hoursByMonth } from './calendarGrid'
import { toAppError } from './errors'
import { ADMIN_NAV } from './nav'
import source from './attendance.ts?raw'

beforeEach(() => {
  api.rpc.mockReset(); api.from.mockReset(); api.selected = []; api.results = {}
  api.from.mockImplementation((table: string) => {
    const q = {
      select: (c: string) => { api.selected.push(`${table}: ${c}`); return q }, eq: () => q, order: () => q,
      then: (ok: (v: unknown) => unknown) => Promise.resolve(api.results[table] ?? { data: [], error: null }).then(ok),
    }
    return q
  })
})

const row = (id: string, hours: number, title = 'Packing') => ({ id, hours, verified_at: '2026-11-20T10:00:00Z', note: null, organizations: { name: 'Org A' }, shifts: { starts_at: '2026-11-20T06:00:00Z', ends_at: '2026-11-20T09:00:00Z', opportunities: { title, cause: 'health', compensation_type: 'voluntary' } } })
const eff = (id: string, hours: number, original_hours: number, corrected = hours !== original_hours) => ({ id, hours, original_hours, corrected })

describe('corrected hours', () => {
  it('replaces hours, keeps the original, and leaves reversed attendance out', () => {
    const m = mergeCorrected([row('a', 3), row('b', 2), row('c', 1)], [eff('a', 1.5, 3), eff('c', 1, 1)])
    expect(m.map((r) => [r.id, r.hours, r.original_hours, r.corrected])).toEqual([['a', 1.5, 3, true], ['c', 1, 1, false]])
  })
  it('accepts numbers sent as text and does not change its input', () => {
    const input = [row('a', 3)]
    expect(mergeCorrected(input, [{ id: 'a', hours: '2.50', original_hours: '3.00', corrected: true }])[0].hours).toBe(2.5)
    expect(input[0].hours).toBe(3)
  })
  it('ignores corrections of rows that are not shown, and handles nothing', () => {
    expect(mergeCorrected([], [eff('x', 1, 1)])).toEqual([])
    expect(mergeCorrected([row('a', 3)], [])).toEqual([])
  })
  it('totals, experience and the monthly chart all use the corrected value', () => {
    const m = mergeCorrected([row('a', 3), row('b', 2, 'Packing'), row('c', 4, 'Teaching')], [eff('a', 0.5, 3), eff('c', 4, 4)])
    const exp = summarizeExperience(m as unknown as RecordRow[])
    expect(exp.map((e) => [e.title, Number(e.hours), e.sessions]).sort()).toEqual([['Packing', 0.5, 1], ['Teaching', 4, 1]])
    const months = hoursByMonth(m.map((r) => ({ hours: r.hours, when: r.shifts.starts_at })), Date.parse('2026-11-30T00:00:00Z'), 6)
    expect(months.reduce((n, x) => n + x.hours, 0)).toBe(4.5)
    expect(m.reduce((n, r) => n + r.hours, 0)).toBe(4.5)
  })
})

describe('experience record data', () => {
  it('before wk17: the existing request only, unchanged values', async () => {
    api.results.participation_records = { data: [row('a', 3)], error: null }
    const r = await getMyRecord('u', false)
    expect(r[0]).toMatchObject({ hours: 3, original_hours: 3, corrected: false })
    expect(api.from.mock.calls.map((c) => c[0])).toEqual(['participation_records'])
  })
  it('with wk17: corrected hours', async () => {
    api.results.participation_records = { data: [row('a', 3), row('b', 2)], error: null }
    api.results.participation_effective = { data: [eff('a', 1, 3)], error: null }
    expect((await getMyRecord('u', true)).map((r) => [r.id, r.hours])).toEqual([['a', 1]])
  })
  it('with wk17: if corrected hours cannot be loaded it fails, never showing the original hours', async () => {
    api.results.participation_records = { data: [row('a', 3)], error: null }
    api.results.participation_effective = { data: null, error: { message: 'down', status: 503 } }
    await expect(getMyRecord('u', true)).rejects.toThrow()
  })
  it('no record yet', async () => {
    api.results.participation_records = { data: null, error: null }
    expect(await getMyRecord('u', false)).toEqual([])
  })
})

describe('privacy', () => {
  it('a volunteer’s corrections never request evidence or the administrator, and reasons come from the private table', async () => {
    api.results.attendance_corrections = { data: [{ id: 'c1' }, { id: 'c2' }], error: null }
    api.results.attendance_correction_notes = { data: [{ correction_id: 'c1', reason: 'Left early' }], error: null }
    expect((await getMyCorrections('u')).map((c) => c.reason)).toEqual(['Left early', null])
    expect(api.selected.join(' | ')).not.toMatch(/evidence|corrected_by|\*/)
    expect(api.selected.find((s) => s.startsWith('attendance_corrections:'))).not.toContain('reason')
    expect(api.selected.find((s) => s.startsWith('attendance_correction_notes:'))).toContain('reason')
  })
  it('a failure to load reasons is an error, not a silent gap', async () => {
    api.results.attendance_correction_notes = { data: null, error: { message: 'down', status: 503 } }
    await expect(getMyCorrections('u')).rejects.toThrow()
  })
  it('only the volunteer’s own list asks for reasons; no staff page reads corrections', () => {
    const pages = import.meta.glob<string>(['../pages/*.tsx', '../components/**/*.tsx', './*.ts', '!./attendance.ts', '!../**/*.test.*'], { query: '?raw', import: 'default', eager: true })
    expect(Object.keys(pages).length).toBeGreaterThan(30)
    for (const [f, text] of Object.entries(pages)) {
      expect(text.includes('attendance_correction'), f).toBe(false)
      if (/getMyCorrections|CorrectionsList/.test(text)) expect(f).toMatch(/RecordPage|CorrectionsList/)
      if (/Org|ShiftManage/.test(f)) expect(text, f).not.toMatch(/getAttendanceHistory|getMyCorrections/)
    }
  })
  it('never edits or deletes: the module only reads tables and calls functions', () => {
    expect(source).not.toMatch(/\.(insert|update|delete|upsert)\(/)
    expect(source).not.toMatch(/localStorage|sessionStorage|console\./)
  })
})

describe('switch', () => {
  it('is off until wk17 is applied, and hides the menu entry', () => {
    expect(ATTENDANCE_V2_LIVE).toBe(false)
    expect(ADMIN_NAV.some((n) => n.to === '/admin/attendance')).toBe(false)
  })
  it('staff limits apply only when live and only for a suspended organization', () => {
    const m = [{ org_id: 'a', organization: { status: 'suspended' } }, { org_id: 'b', organization: { status: 'verified' } }]
    expect([staffLimited(m, 'a', true), staffLimited(m, 'b', true), staffLimited(m, 'c', true), staffLimited(m, 'a', false), staffLimited(m, 'a')]).toEqual([true, false, false, false, false])
  })
})

describe('form rules', () => {
  const ok = { reason: 'Checked by the team', evidence: 'Signed sheet 12' }
  for (const [t, v] of [['2', 2], ['2.5', 2.5], [' 0 ', 0], ['0.25', 0.25], ['', null], ['-1', null], ['1e1', null], ['1,5', null], ['2.555', null], ['abc', null], ['100', null], ['0x2', null]] as const) {
    it(`hours "${t}" → ${v}`, () => expect(parseHours(t)).toBe(v))
  }
  it('reason and evidence are required for every action', () => {
    for (const kind of ['confirm', 'no_show', 'correct'] as const) {
      const e = actionErrors({ kind, hours: '1', reason: '   ', evidence: 'short' }, 3, 2)
      expect(Object.keys(e).sort()).toEqual(['evidence', 'reason'])
    }
    expect(actionErrors({ kind: 'no_show', hours: '', ...ok }, 3, null)).toEqual({})
    expect(actionErrors({ kind: 'confirm', hours: '1', reason: 'x'.repeat(501), evidence: ok.evidence }, 3, null).reason).toBeTruthy()
  })
  it('confirm: more than zero, at most the shift, never assumed', () => {
    const e = (hours: string) => actionErrors({ kind: 'confirm', hours, ...ok }, 3, null).hours
    expect([e(''), e('0'), e('3.01')].every(Boolean)).toBe(true)
    expect(e('3')).toBeUndefined()
  })
  it('correct: zero allowed, no change refused', () => {
    const e = (hours: string) => actionErrors({ kind: 'correct', hours, ...ok }, 3, 2).hours
    expect(e('0')).toBeUndefined(); expect(e('3')).toBeUndefined()
    expect([e('2'), e('4')].every(Boolean)).toBe(true)
  })
  it('a recorded attendance can only be corrected', () => {
    expect(allowedKinds('attended')).toEqual(['correct']); expect(allowedKinds('no_show')).toEqual(['confirm'])
    expect(allowedKinds('confirmed')).toEqual(['confirm', 'no_show']); expect(allowedKinds('cancelled')).toEqual([]); expect(allowedKinds('waitlisted')).toEqual([])
  })
  it('the summary says when attendance is reversed', () => {
    expect(actionSummary('correct', 0, 2)).toMatch(/2 → 0.*reversed/); expect(actionSummary('correct', 1, 2)).toBe('Change 2 → 1 hours.'); expect(actionSummary('no_show', null, null)).toContain('No hours')
  })
})

describe('calls', () => {
  it('sends the value the administrator saw', async () => {
    api.rpc.mockResolvedValue({ data: { hours_before: 2, hours_after: 1 }, error: null })
    await correctAttendance({ participationId: 'p', expected: 2, hours: 1, reason: 'r', evidence: 'e' })
    expect(api.rpc.mock.calls).toEqual([['admin_correct_attendance', { p_participation_id: 'p', p_expected_hours: 2, p_new_hours: 1, p_reason: 'r', p_evidence: 'e' }]])
  })
  it('resolve and queue', async () => {
    api.rpc.mockResolvedValue({ data: [], error: null })
    await resolveAttendance({ signupId: 's', attended: false, hours: null, reason: 'r', evidence: 'e' })
    await getAttendanceQueue('o', 3)
    expect(api.rpc.mock.calls[0]).toEqual(['admin_resolve_attendance', { p_signup_id: 's', p_attended: false, p_hours: null, p_reason: 'r', p_evidence: 'e' }])
    expect(api.rpc.mock.calls[1]).toEqual(['admin_attendance_queue', { p_org_id: 'o', p_limit: 50, p_offset: 100 }])
  })
  it('an unknown sign-up is an error, not an empty screen', async () => {
    api.rpc.mockResolvedValue({ data: null, error: null })
    await expect(getAttendanceHistory('x')).rejects.toMatchObject({ code: 'WK_SIGNUP_NOT_FOUND' })
  })
})

describe('messages', () => {
  for (const code of ['WK_FORBIDDEN', 'WK_SHIFT_DURING_SUSPENSION', 'WK_SHIFT_NOT_ENDED', 'WK_ATTENDANCE_WINDOW_CLOSED', 'WK_CONFLICT_OF_INTEREST', 'WK_SELF_VERIFICATION', 'WK_ALREADY_RECORDED', 'WK_CORRECTION_CONFLICT', 'WK_REASON_REQUIRED', 'WK_EVIDENCE_REQUIRED', 'WK_INVALID_HOURS', 'WK_ORG_NOT_VERIFIED']) {
    it(`${code} is explained`, () => {
      const e = toAttendanceError({ message: code, code: 'P0001' })
      expect(e.code).toBe(code); expect(e.message).not.toContain('WK_'); expect(e.message.length).toBeGreaterThan(15)
      expect(toAppError({ message: code, code: 'P0001' }).message).not.toBe('The request was rejected.')
    })
  }
  it('a correction conflict keeps its meaning although it uses a retryable SQL code', () => {
    const e = toAttendanceError({ message: 'WK_CORRECTION_CONFLICT', code: '40001' })
    expect(e.code).toBe('WK_CORRECTION_CONFLICT'); expect(e.retryable).toBe(false)
  })
  it('a lost connection never suggests repeating the action', () => {
    const e = toAttendanceError(new TypeError('Failed to fetch'))
    expect(e.code).toBe('ATTENDANCE_UNCONFIRMED'); expect(e.retryable).toBe(false); expect(e.message).toContain('Reload and check')
  })
  it('rules', () => { expect(ruleText('ok')).toBeNull(); expect(ruleText('WK_SOMETHING_NEW')).toBe('This shift cannot be reviewed now.') })
})
