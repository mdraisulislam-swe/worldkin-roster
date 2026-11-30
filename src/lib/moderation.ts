import type { SupabaseClient } from '@supabase/supabase-js'
import { db } from './supabase'
import { toAppError } from './errors'

/** Independent moderation needs proposal wk30 (owner decision M08, 2026-11-30). Keep this false until it is applied. */
export const MODERATION_V2_LIVE: boolean = false
export type CaseKind = 'complaint' | 'listing' | 'review'

/** A hint for the screen only: the database decides, and also knows earlier memberships. */
export const isInvolved = (uid: string | undefined, orgSlugs: ReadonlySet<string>, c: { person?: string | null; slug?: string | null }) =>
  MODERATION_V2_LIVE && ((!!uid && c.person === uid) || (!!c.slug && orgSlugs.has(c.slug)))

export function escalationText(r: { replayed: boolean; independent_admins: number }): string {
  const who = r.independent_admins > 0
    ? `${r.independent_admins} independent administrator${r.independent_admins === 1 ? '' : 's'} can decide.`
    : 'No independent administrator is available. The case stays pending; ask the platform owner to appoint one.'
  return `${r.replayed ? 'This case was already escalated.' : 'Independent decision requested.'} ${who}`
}
export async function escalateModeration(kind: CaseKind, caseId: string, note: string) {
  if (!MODERATION_V2_LIVE) throw new Error('Not available yet.')
  const { data, error } = await (db() as unknown as SupabaseClient).rpc('escalate_moderation', { p_kind: kind, p_case: caseId, p_note: note })
  if (error) throw toAppError(error)
  return data as { replayed: boolean; independent_admins: number }
}
