/** wk28 screens. Switched off: no request and the attendance screen as before. */
import { expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => [] as string[])
vi.mock('./supabase', () => ({ supabase: null, db: () => { calls.push('db'); throw new Error('no network') } }))

import { WORK_MARKS_LIVE, attendanceError, correctionLimit, getWorkTimes, markWork, nextMark, recordedHours } from './workMarks'
import { toAppError } from './errors'
import page from '../pages/ShiftManagePage.tsx?raw'
import source from './workMarks.ts?raw'

const at = (s: string) => `2026-11-30T${s}+00:00`
it('off until wk28 is applied', async () => {
  expect(WORK_MARKS_LIVE).toBe(false)
  await expect(getWorkTimes(['a'])).rejects.toThrow(/Not available/)
  await expect(markWork('a', 'completed')).rejects.toThrow(/Not available/)
  expect(calls).toEqual([])
  expect(page).toContain('enabled: WORK_MARKS_LIVE && ')
})
it('hours come only from both recorded times, rounded down, never above the plan', () => {
  expect(recordedHours(undefined, 2)).toBeNull()
  expect(recordedHours({ started: at('09:00:00') }, 2)).toBeNull()
  expect(recordedHours({ completed: at('09:00:00') }, 2)).toBeNull()
  expect(recordedHours({ started: at('09:00:00'), completed: at('10:00:00.000000') }, 2)).toBe(1) // early
  expect(recordedHours({ started: at('09:15:00'), completed: at('10:00:59.9') }, 2)).toBe(0.76) // late arrival: 45.998 minutes
  expect(recordedHours({ started: at('09:00:00'), completed: at('13:00:00') }, 2)).toBe(2) // late completion
  expect(recordedHours({ started: at('09:00:00'), completed: at('09:00:20') }, 2)).toBe(0)
  expect(recordedHours({ started: 'x', completed: 'y' }, 2)).toBeNull()
})
it('administrators: recorded time first, then what was first verified, then nothing', () => {
  const both = { started: at('09:00:00'), completed: at('10:00:00') }
  expect(correctionLimit(both, 2, 0.5)).toEqual({ max: 1, from: 'recorded' })
  expect(correctionLimit(both, 2, null)).toEqual({ max: 1, from: 'recorded' })
  expect(correctionLimit({ started: at('09:00:00'), completed: at('15:00:00') }, 2, 1)).toEqual({ max: 2, from: 'recorded' })
  expect(correctionLimit({ started: at('09:00:00') }, 2, 1.5)).toEqual({ max: 1.5, from: 'verified' })
  expect(correctionLimit({}, 2, null)).toEqual({ max: 0, from: 'missing' })
})
it('start comes first, then completion, then nothing', () => {
  expect(nextMark(undefined)).toBe('started')
  expect(nextMark({ started: at('09:00:00') })).toBe('completed')
  expect(nextMark({ started: at('09:00:00'), completed: at('10:00:00') })).toBeNull()
})
it('refusals are explained', () => {
  const m = (c: string) => toAppError({ message: c }).message
  expect(attendanceError({ message: 'WK_CONFLICT_OF_INTEREST' })).toMatch(/was staff of your organization/)
  expect(attendanceError({ message: 'WK_SHIFT_FULL' })).toBe(m('WK_SHIFT_FULL'))
  for (const c of ['WK_RECIPROCAL_VERIFICATION', 'WK_WORK_TIME_MISSING', 'WK_HOURS_EXCEED_RECORDED', 'WK_WORK_NOT_STARTED']) expect(m(c)).not.toBe('The request was rejected.')
})
it('no time is sent, a confirmation is asked, and a second press does nothing', () => {
  expect(source).toContain('{ p_signup_id: signupId })')
  expect(page).toMatch(/if \(work\.isPending\) return\s+if \(await dialog\.confirm\(/)
  expect(page).toContain("Another staff member must verify you")
})
