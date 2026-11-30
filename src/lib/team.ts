import type { SupabaseClient } from '@supabase/supabase-js'
import { db } from './supabase'
import { toAppError } from './errors'
import type { Enums } from './database.types'

/**
 * Role change and leaving an organization need proposal wk20. Keep this false until it is applied: the buttons stay
 * hidden and no request is made. The database decides who may do it and keeps one active admin.
 */
export const TEAM_ROLES_LIVE: boolean = false

type OrgRole = Enums<'org_role'>
export const roleLabel = (r: OrgRole) => (r === 'org_admin' ? 'Organization admin' : 'Coordinator')
export const otherRole = (r: OrgRole): OrgRole => (r === 'org_admin' ? 'coordinator' : 'org_admin')

const raw = () => db() as unknown as SupabaseClient
async function call(fn: string, args: Record<string, unknown>) {
  if (!TEAM_ROLES_LIVE) throw new Error('Not available yet.')
  const { error } = await raw().rpc(fn, args)
  if (error) throw toAppError(error)
}
export const setMemberRole = (orgId: string, userId: string, role: OrgRole) => call('set_org_member_role', { p_org_id: orgId, p_user_id: userId, p_role: role })
export const leaveOrganization = (orgId: string) => call('leave_organization', { p_org_id: orgId })
