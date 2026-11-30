import type { SupabaseClient } from '@supabase/supabase-js'
import { db } from './supabase'
import { toAppError } from './errors'
import type { ComplaintStatus } from './platform'

/**
 * Person reports, blocking and appeals need proposal wk22. Keep this false until it is applied: nothing is shown and no
 * request is made. The database decides who may do and see what.
 */
export const SAFETY_V2_LIVE: boolean = false

export const REPORT_CATEGORIES = { safety: 'Safety', harassment: 'Harassment', discrimination: 'Discrimination', dishonesty: 'Dishonesty', other: 'Other' } as const
export type ReportCategory = keyof typeof REPORT_CATEGORIES
export const APPEAL_KINDS = {
  account_suspension: 'Suspension of my account', organization_rejected: 'Rejection of my organization',
  organization_suspended: 'Suspension of my organization', feedback_hidden: 'My review was hidden',
} as const
export type AppealKind = keyof typeof APPEAL_KINDS
export type Appeal = { id: string; kind: AppealKind; target_id: string; decided_on: string; statement: string; status: 'open' | 'accepted' | 'declined'; answer: string | null; answered_at: string | null; created_at: string }
export type MyReport = { id: string; category: ReportCategory; status: ComplaintStatus; created_at: string }
export type AdminReport = { report_id: string; reporter_name: string; subject_name: string; org_name: string; category: ReportCategory; description: string; status: ComplaintStatus; admin_note: string | null; created_at: string }
export type OrgBlock = { org_id: string; organizations: { name: string; slug: string } | null }

/** Same lengths as the database. */
export function lengthProblem(v: string, min: number, max: number): string | null {
  const n = v.trim().length
  return n < min ? `Write at least ${min} characters.` : n > max ? `At most ${max} characters.` : null
}

/** What this person can appeal, from what they already see. The database checks again. */
export function appealOptions(o: {
  userId: string; suspendedAt: string | null | undefined
  orgs: { org_id: string; role: string; organization: { name: string; status: string } | null }[]
  hiddenFeedback: { id: string }[]
}): { kind: AppealKind; target: string; label: string }[] {
  const out: { kind: AppealKind; target: string; label: string }[] = []
  if (o.suspendedAt) out.push({ kind: 'account_suspension', target: o.userId, label: APPEAL_KINDS.account_suspension })
  for (const m of o.orgs) {
    const s = m.organization?.status
    if (m.role === 'org_admin' && (s === 'rejected' || s === 'suspended')) {
      const kind = `organization_${s}` as const
      out.push({ kind, target: m.org_id, label: `${APPEAL_KINDS[kind]}: ${m.organization?.name}` })
    }
  }
  o.hiddenFeedback.forEach((f, i) => out.push({ kind: 'feedback_hidden', target: f.id, label: `${APPEAL_KINDS.feedback_hidden}${o.hiddenFeedback.length > 1 ? ` (${i + 1})` : ''}` }))
  return out
}

const raw = () => db() as unknown as SupabaseClient
async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  if (!SAFETY_V2_LIVE) throw new Error('Not available yet.')
  const { data, error } = await raw().rpc(fn, args)
  if (error) throw toAppError(error)
  return data as T
}
async function read<T>(query: () => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  if (!SAFETY_V2_LIVE) return []
  const { data, error } = await query()
  if (error) throw toAppError(error)
  return (data ?? []) as T[]
}
export const setOrgBlock = (orgId: string, on: boolean) => call<unknown>('set_org_block', { p_org_id: orgId, p_on: on })
export const setVolunteerBlock = (orgId: string, volunteerId: string, on: boolean, reason: string | null) => call<unknown>('set_volunteer_block', { p_org_id: orgId, p_volunteer_id: volunteerId, p_on: on, p_reason: reason })
export const submitPersonReport = (subjectId: string, orgId: string, category: ReportCategory, description: string) => call<string>('submit_person_report', { p_subject_id: subjectId, p_org_id: orgId, p_category: category, p_description: description })
export const submitAppeal = (kind: AppealKind, target: string, statement: string) => call<string>('submit_appeal', { p_kind: kind, p_target_id: target, p_statement: statement })
export const getAdminReports = () => call<AdminReport[]>('admin_person_reports', { p_status: null, p_limit: 100 })
export const handleReport = (id: string, status: ComplaintStatus, note: string | null) => call<unknown>('admin_handle_person_report', { p_report_id: id, p_status: status, p_note: note })
export const decideAppeal = (id: string, accept: boolean, answer: string) => call<unknown>('decide_appeal', { p_appeal_id: id, p_accept: accept, p_answer: answer })
const APPEAL_COLUMNS = 'id, kind, target_id, decided_on, statement, status, answer, answered_at, created_at'
export const getMyAppeals = (userId: string) => read<Appeal>(() => raw().from('appeals').select(APPEAL_COLUMNS).eq('appellant_id', userId).order('created_at', { ascending: false }))
export const getAllAppeals = () => read<Appeal>(() => raw().from('appeals').select(APPEAL_COLUMNS).order('created_at', { ascending: false }).limit(100))
export const getMyReports = (userId: string) => read<MyReport>(() => raw().from('person_reports').select('id, category, status, created_at').eq('reporter_id', userId).order('created_at', { ascending: false }).limit(50))
export const getMyOrgBlocks = (userId: string) => read<OrgBlock>(() => raw().from('org_volunteer_blocks').select('org_id, organizations(name, slug)').eq('side', 'volunteer').eq('volunteer_id', userId))
export const getVolunteerBlocks = (orgId: string) => read<{ volunteer_id: string; reason: string }>(() => raw().from('org_volunteer_blocks').select('volunteer_id, reason').eq('side', 'organization').eq('org_id', orgId))
export const getMyHiddenFeedback = (userId: string) => read<{ id: string }>(() => raw().from('feedback').select('id').eq('volunteer_id', userId).eq('status', 'hidden'))
