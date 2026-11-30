/**
 * Attendance review and corrected hours (proposal wk17). Originals are never edited: the database keeps them and adds
 * correction entries. Every call is authorized again by the database (platform administrators only); nothing here
 * grants access. Evidence is returned to administrators only.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { db } from './supabase'
import { AppError, toAppError } from './errors'

/**
 * Keep this false until supabase/proposals/wk17_suspension_access.sql is applied, so no request ever touches a function,
 * view or table that does not exist yet. While false, the app behaves exactly as before.
 */
export const ATTENDANCE_V2_LIVE: boolean = false

export const TEXT_MIN = 10
export const TEXT_MAX = 500

const raw = () => db() as unknown as SupabaseClient
async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await raw().rpc(fn, args)
  if (error) throw toAttendanceError(error)
  return data as T
}

// ---- administrator data -----------------------------------------------------------------------------------------
type Num = number | string
export type QueueRow = {
  signup_id: string; shift_id: string; shift_title: string | null; starts_at: string; ends_at: string; volunteer_id: string
  volunteer_name: string; status: 'confirmed' | 'no_show'; during_suspension: boolean; rule: string; total_count: number
}
export type RecordedRow = {
  signup_id: string; participation_id: string; shift_id: string; shift_title: string | null; starts_at: string; ends_at: string
  volunteer_id: string; volunteer_name: string; original_hours: Num; current_hours: Num; corrections: number
  during_suspension: boolean; rule: string; total_count: number
}
export type CorrectionEntry = {
  id: string; seq: number; kind: 'hours' | 'no_show_reversed'; hours_before: Num; hours_after: Num
  previous_recorded_at: string | null; reason: string; evidence: string; created_at: string
}
export type AttendanceHistory = {
  signup: { id: string; status: string; recorded_at: string | null }
  shift_hours: Num
  rule: string
  record: { id: string; original_hours: Num; current_hours: Num; verified_at: string } | null
  corrections: CorrectionEntry[]
}
export const PAGE = 50
const page = (orgId: string, n: number) => ({ p_org_id: orgId, p_limit: PAGE, p_offset: (n - 1) * PAGE })
export const getAttendanceQueue = (orgId: string, n = 1) => call<QueueRow[]>('admin_attendance_queue', page(orgId, n))
export const getRecordedAttendance = (orgId: string, n = 1) => call<RecordedRow[]>('admin_attendance_records', page(orgId, n))
export async function getAttendanceHistory(signupId: string): Promise<AttendanceHistory> {
  const h = await call<AttendanceHistory | null>('admin_attendance_history', { p_signup_id: signupId })
  if (!h) throw new AppError('This sign-up could not be found.', 'WK_SIGNUP_NOT_FOUND')
  return h
}
export const resolveAttendance = (v: { signupId: string; attended: boolean; hours: number | null; reason: string; evidence: string }) =>
  call<{ status: string; hours: Num | null }>('admin_resolve_attendance', { p_signup_id: v.signupId, p_attended: v.attended, p_hours: v.hours, p_reason: v.reason, p_evidence: v.evidence })
/** `expected` is the value the administrator saw: the database refuses if it changed meanwhile. */
export const correctAttendance = (v: { participationId: string; expected: number; hours: number; reason: string; evidence: string }) =>
  call<{ hours_before: Num; hours_after: Num }>('admin_correct_attendance', { p_participation_id: v.participationId, p_expected_hours: v.expected, p_new_hours: v.hours, p_reason: v.reason, p_evidence: v.evidence })

// ---- messages -----------------------------------------------------------------------------------------------------
/** Why an administrator may not act on a shift now (the same codes the functions raise). */
const RULES: Record<string, string> = {
  WK_SHIFT_DURING_SUSPENSION: 'This shift was held during a suspension. It can be reviewed after the organization is reinstated.',
  WK_SHIFT_NOT_ENDED: 'This shift has not ended yet.',
  WK_SHIFT_CANCELLED: 'This shift was cancelled.',
  WK_ATTENDANCE_WINDOW_CLOSED: 'The 90-day review period for this shift has ended.',
  WK_ORG_NOT_VERIFIED: 'This organization is not currently approved, so its attendance cannot be reviewed.',
}
export const ruleText = (rule: string): string | null => (rule === 'ok' ? null : RULES[rule] ?? 'This shift cannot be reviewed now.')

const ERRORS: Record<string, string> = {
  ...RULES,
  WK_FORBIDDEN: 'Only platform administrators can do this. If your account uses an authenticator, enter a code under Admin → Security and try again.',
  WK_CONFLICT_OF_INTEREST: 'You belong to this organization, so another administrator must review it.',
  WK_SELF_VERIFICATION: 'You cannot review your own attendance.',
  WK_ALREADY_RECORDED: 'This attendance has already been recorded. Reload, then use a correction if it is wrong.',
  WK_CORRECTION_CONFLICT: 'The hours changed since you opened this page. Reload and check the current value before trying again.',
  WK_REASON_REQUIRED: `Give a reason (${TEXT_MIN}–${TEXT_MAX} characters).`,
  WK_EVIDENCE_REQUIRED: `Describe the supporting evidence (${TEXT_MIN}–${TEXT_MAX} characters).`,
  WK_INVALID_HOURS: 'Hours must be within the length of the shift, with at most two decimals.',
}
export function toAttendanceError(err: unknown): AppError {
  const e = toAppError(err)
  if (e.code && ERRORS[e.code]) return new AppError(ERRORS[e.code], e.code)
  // No answer: the action may have been saved. Never suggest blindly repeating it.
  if (e.code === 'TIMEOUT' || e.code === 'NETWORK') return new AppError('The connection was lost, so we do not know whether this was saved. Reload and check before trying again.', 'ATTENDANCE_UNCONFIRMED')
  return e
}

// ---- form rules (the database checks them again) ------------------------------------------------------------------
export type ActionKind = 'confirm' | 'no_show' | 'correct'
/** What can be done with a sign-up in this state. A recorded attendance can only be corrected. */
export const allowedKinds = (status: string): ActionKind[] => (status === 'confirmed' ? ['confirm', 'no_show'] : status === 'no_show' ? ['confirm'] : status === 'attended' ? ['correct'] : [])
export type ActionInput = { kind: ActionKind; hours: string; reason: string; evidence: string }
export type ActionErrors = Partial<Record<'hours' | 'reason' | 'evidence', string>>

/** Plain decimal numbers with at most two decimals; anything else is null. */
export function parseHours(text: string): number | null {
  const t = text.trim()
  return /^\d{1,2}(\.\d{1,2})?$/.test(t) ? Number(t) : null
}
const textError = (label: string, v: string) => {
  const n = v.trim().length
  return n < TEXT_MIN || n > TEXT_MAX ? `${label} must have ${TEXT_MIN}–${TEXT_MAX} characters.` : undefined
}
export function actionErrors(v: ActionInput, max: number, current: number | null): ActionErrors {
  const out: ActionErrors = {}
  if (v.kind !== 'no_show') {
    const h = parseHours(v.hours)
    if (h === null) out.hours = 'Enter the hours, for example 2 or 2.5.'
    else if (v.kind === 'confirm' && h <= 0) out.hours = 'Hours must be more than 0. Use “Did not attend” instead.'
    else if (h > max) out.hours = `The shift lasts ${max} hours, so that is the most that can be recorded.`
    else if (v.kind === 'correct' && current !== null && h === current) out.hours = 'This is already the current value.'
  }
  const r = textError('The reason', v.reason), e = textError('The evidence', v.evidence)
  if (r) out.reason = r
  if (e) out.evidence = e
  return out
}
/** What will happen, in plain words, shown before saving. */
export function actionSummary(kind: ActionKind, hours: number | null, current: number | null): string {
  if (kind === 'no_show') return 'Record that the volunteer did not attend. No hours are added.'
  if (kind === 'confirm') return `Confirm ${hours} hour${hours === 1 ? '' : 's'}.`
  return hours === 0 ? `Change ${current} → 0 hours: the attendance is reversed and leaves the volunteer’s record and certificates.` : `Change ${current} → ${hours} hours.`
}

// ---- corrected hours for the volunteer ----------------------------------------------------------------------------
export type EffectiveRow = { id: string; hours: Num; original_hours: Num; corrected: boolean }
export type OwnCorrection = { id: string; participation_id: string; seq: number; kind: 'hours' | 'no_show_reversed'; hours_before: Num; hours_after: Num; reason: string | null; created_at: string }

/** Original rows with corrected hours; reversed attendance (not in `eff`) is left out. Never falls back to raw hours. */
export function mergeCorrected<T extends { id: string; hours: Num }>(rows: T[], eff: EffectiveRow[]): (T & { original_hours: number; corrected: boolean })[] {
  const byId = new Map(eff.map((e) => [e.id, e]))
  return rows.flatMap((r) => {
    const e = byId.get(r.id)
    return e ? [{ ...r, hours: Number(e.hours), original_hours: Number(e.original_hours), corrected: e.corrected }] : []
  })
}
async function list<T>(q: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const { data, error } = await q
  if (error) throw toAppError(error)
  return (data ?? []) as T[]
}
export const getMyEffective = (uid: string) => list<EffectiveRow>(raw().from('participation_effective').select('id, hours, original_hours, corrected').eq('volunteer_id', uid))
/** Own corrections with their reasons (a separate table staff cannot read). Evidence is not readable here, and is not requested. */
export async function getMyCorrections(uid: string): Promise<OwnCorrection[]> {
  const [items, notes] = await Promise.all([
    list<Omit<OwnCorrection, 'reason'>>(raw().from('attendance_corrections').select('id, participation_id, seq, kind, hours_before, hours_after, created_at').eq('volunteer_id', uid).order('created_at', { ascending: false })),
    list<{ correction_id: string; reason: string }>(raw().from('attendance_correction_notes').select('correction_id, reason').eq('volunteer_id', uid)),
  ])
  const reasons = new Map(notes.map((n) => [n.correction_id, n.reason]))
  return items.map((c) => ({ ...c, reason: reasons.get(c.id) ?? null }))
}

/** True when staff of this organization are limited by its suspension (only once wk17 is live). */
export function staffLimited(memberships: { org_id: string; organization: { status: string } | null }[], orgId: string, live = ATTENDANCE_V2_LIVE): boolean {
  return live && memberships.find((m) => m.org_id === orgId)?.organization?.status === 'suspended'
}
export const SUSPENDED_STAFF_NOTE = 'This organization is suspended. Applicants, rosters, offers and attendance are not available to staff until it is reinstated. Recorded hours are kept, and Worldkin administrators can review attendance for shifts that ended before the suspension.'
