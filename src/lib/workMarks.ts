import type { SupabaseClient } from '@supabase/supabase-js'
import { db } from './supabase'
import { toAppError } from './errors'

/** Work times need proposal wk28 (owner decisions 2026-11-30). Keep this false until it is applied. */
export const WORK_MARKS_LIVE: boolean = false

export type WorkKind = 'started' | 'completed'
export type WorkTimes = Partial<Record<WorkKind, string>>

/** Hours between the two database times, rounded down, never above the planned shift. Null without both. */
export function recordedHours(t: WorkTimes | undefined, planned: number): number | null {
  if (!t?.started || !t.completed) return null
  // For the form only: the database checks the hours again.
  const h = Math.floor((Date.parse(t.completed) - Date.parse(t.started)) / 36_000) / 100
  return Number.isFinite(h) ? Math.max(0, Math.min(h, planned)) : null
}
/** What an administrator may enter. The recorded time; without it, what was first verified; without both, nothing. */
export function correctionLimit(t: WorkTimes | undefined, planned: number, original: number | null): { max: number; from: 'recorded' | 'verified' | 'missing' } {
  const h = recordedHours(t, planned)
  return h !== null ? { max: h, from: 'recorded' } : original !== null ? { max: original, from: 'verified' } : { max: 0, from: 'missing' }
}
export const nextMark = (t: WorkTimes | undefined): WorkKind | null => (!t?.started ? 'started' : !t.completed ? 'completed' : null)

/** Why hours were refused, in the words of the person who confirms them. */
export function attendanceError(err: unknown): string {
  const e = toAppError(err)
  return e.code === 'WK_CONFLICT_OF_INTEREST' ? 'Hours cannot be verified: this person was staff of your organization before the work was completed.' : e.message
}

const raw = () => db() as unknown as SupabaseClient
const live = () => { if (!WORK_MARKS_LIVE) throw new Error('Not available yet.') }
export async function getWorkTimes(signupIds: string[]): Promise<Record<string, WorkTimes>> {
  live()
  const { data, error } = await raw().from('work_marks').select('signup_id, kind, marked_at').in('signup_id', signupIds)
  if (error) throw toAppError(error)
  const out: Record<string, WorkTimes> = {}
  for (const m of data as { signup_id: string; kind: WorkKind; marked_at: string }[]) (out[m.signup_id] ??= {})[m.kind] = m.marked_at
  return out
}
/** No time is sent: the database clock decides. A repeated request returns the first time. */
export async function markWork(signupId: string, kind: WorkKind) {
  live()
  const { data, error } = await raw().rpc(kind === 'started' ? 'mark_work_started' : 'mark_work_completed', { p_signup_id: signupId })
  if (error) throw toAppError(error)
  return data as { marked_at: string; replayed: boolean }
}
