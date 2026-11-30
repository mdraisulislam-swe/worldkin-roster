import type { SupabaseClient } from '@supabase/supabase-js'
import { db } from './supabase'
import { toAppError } from './errors'

/**
 * Demo marker, name lock, evidence and honest statistics need proposal wk21. Keep this false until it is applied:
 * nothing is shown and no request is made. The database decides who may do what.
 */
export const TRUST_V2_LIVE: boolean = false

export const CHECK_KINDS = {
  group_confirmed: 'Group confirmed its representative',
  registration_reviewed: 'Registration document reviewed',
  safeguarding_reviewed: 'Safeguarding policy reviewed',
} as const
export type CheckKind = keyof typeof CHECK_KINDS
export type OrgCheck = {
  id: string; kind: CheckKind; evidence: string; expires_on: string | null; reviewed_at: string
  revoked_at: string | null; revoke_reason: string | null
}

/** "2026-11-30" in UTC, the calendar the database uses for expiry. */
export const utcDate = (ms: number) => new Date(ms).toISOString().slice(0, 10)
export function checkState(c: Pick<OrgCheck, 'revoked_at' | 'expires_on'>, now: number): 'current' | 'revoked' | 'expired' {
  if (c.revoked_at) return 'revoked'
  return c.expires_on && c.expires_on < utcDate(now) ? 'expired' : 'current'
}
/** Reason and evidence length, as in the database. */
export function textProblem(v: string): string | null {
  const n = v.trim().length
  return n < 10 ? 'Write at least 10 characters.' : n > 500 ? 'At most 500 characters.' : null
}

const raw = () => db() as unknown as SupabaseClient
async function call(fn: string, args: Record<string, unknown>) {
  if (!TRUST_V2_LIVE) throw new Error('Not available yet.')
  const { error } = await raw().rpc(fn, args)
  if (error) throw toAppError(error)
}
export const setOrgDemo = (orgId: string, demo: boolean, reason: string) => call('admin_set_org_demo', { p_org_id: orgId, p_demo: demo, p_reason: reason })
export const renameOrganization = (orgId: string, name: string, reason: string) => call('admin_rename_organization', { p_org_id: orgId, p_name: name, p_reason: reason })
export const recordOrgCheck = (orgId: string, kind: CheckKind, evidence: string, expiresOn: string | null) => call('admin_record_org_check', { p_org_id: orgId, p_kind: kind, p_evidence: evidence, p_expires_on: expiresOn })
export const revokeOrgCheck = (checkId: string, reason: string) => call('admin_revoke_org_check', { p_check_id: checkId, p_reason: reason })
export async function getOrgChecks(orgId: string): Promise<OrgCheck[]> {
  if (!TRUST_V2_LIVE) return []
  const { data, error } = await raw().from('organization_checks').select('id, kind, evidence, expires_on, reviewed_at, revoked_at, revoke_reason').eq('org_id', orgId).order('reviewed_at', { ascending: false })
  if (error) throw toAppError(error)
  return (data ?? []) as OrgCheck[]
}
