import type { SupabaseClient } from '@supabase/supabase-js'
import { db } from './supabase'
import { AppError, toAppError } from './errors'
import { csvCell } from './records'

/** Announcements, notification preferences and the organization report need proposal wk27. Keep this false until then. */
export const COMMS_V2_LIVE: boolean = false

/** Only these can be muted. Offers, cancellations, account, safety and complaint notices always arrive. */
export const MUTABLE_KINDS = {
  org_announcement: 'Announcements from organizations', application_review: 'My application is under review', hours_verified: 'My hours were verified',
  application_new: 'New applications (organization admins)', application_withdrawn: 'Withdrawn applications (organization admins)', offer_declined: 'Declined offers (organization admins)',
} as const
export type MutableKind = keyof typeof MUTABLE_KINDS
export type ReportRow = { opportunity_id: string; title: string; shifts_held: number; volunteers: number; sessions: number; verified_hours: number; no_shows: number }

export function announcementProblems(title: string, body: string): Record<string, string> {
  const out: Record<string, string> = {}, t = title.trim().length, b = body.trim().length
  if (t < 3 || t > 120) out.title = 'Use 3 to 120 characters.'
  if (b < 10 || b > 500) out.body = 'Use 10 to 500 characters.'
  if (/(https?:|www\.)/i.test(title + body)) out.body = 'Links are not allowed.'
  return out
}
export function periodProblem(from: string, to: string): string | null {
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000
  return Number.isFinite(days) && days >= 0 && days <= 366 ? null : 'Choose a period of up to one year.'
}
export function reportCsv(rows: ReportRow[], from: string, to: string): string {
  const head = ['Opportunity', 'Shifts held', 'Volunteers', 'Verified sessions', 'Verified hours', 'No-shows']
  return [[`Verified results ${from} to ${to}`], head, ...rows.map((r) => [r.title, r.shifts_held, r.volunteers, r.sessions, Number(r.verified_hours), r.no_shows])].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

const raw = () => db() as unknown as SupabaseClient
const live = () => { if (!COMMS_V2_LIVE) throw new Error('Not available yet.') }
async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  live()
  const { data, error } = await raw().rpc(fn, args)
  if (error) throw toAppError(error)
  return data as T
}
export const sendAnnouncement = (opportunityId: string, title: string, body: string) => call<{ recipients: number }>('send_announcement', { p_opportunity_id: opportunityId, p_title: title, p_body: body })
export const getOrgReport = (orgId: string, from: string, to: string) => call<ReportRow[]>('org_report', { p_org_id: orgId, p_from: from, p_to: to })
export async function getMuted(userId: string): Promise<MutableKind[]> {
  live()
  const { data, error } = await raw().from('notification_preferences').select('muted').eq('user_id', userId).maybeSingle()
  if (error) throw toAppError(error)
  return ((data as { muted?: MutableKind[] } | null)?.muted ?? []).filter((k) => k in MUTABLE_KINDS)
}
export async function saveMuted(userId: string, muted: MutableKind[]) {
  live()
  const upd = await raw().from('notification_preferences').update({ muted }).eq('user_id', userId).select('user_id')
  if (upd.error) throw toAppError(upd.error)
  if ((upd.data ?? []).length === 1) return
  const ins = await raw().from('notification_preferences').insert({ user_id: userId, muted }).select('user_id')
  if (ins.error) throw toAppError(ins.error)
  if ((ins.data ?? []).length !== 1) throw new AppError('This was not saved. Reload the page and try again.', 'NOT_SAVED')
}
