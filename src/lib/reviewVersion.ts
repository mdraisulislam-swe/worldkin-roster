import type { SupabaseClient } from '@supabase/supabase-js'
import { db } from './supabase'
import type { Enums } from './database.types'
import { toAppError } from './errors'

/** Deciding on the version that was read needs proposal wk31 (M02a). Keep this false until it is applied. */
export const REVIEW_V2_LIVE: boolean = false

export type SeenVersion = { org: string; priv: string | null }
/** `undefined` private details = not loaded yet, so nothing was read; `null` = loaded, there are none. */
export function seenVersion(orgUpdatedAt: string | undefined, priv: { updated_at?: string } | null | undefined): SeenVersion | null {
  if (!orgUpdatedAt || priv === undefined) return null
  if (priv === null) return { org: orgUpdatedAt, priv: null }
  return priv.updated_at ? { org: orgUpdatedAt, priv: priv.updated_at } : null
}
/** The times go back exactly as they came (microseconds), and the database compares them. */
export async function reviewAsSeen(orgId: string, decision: Enums<'org_status'>, reason: string | undefined, seen: SeenVersion) {
  if (!REVIEW_V2_LIVE) throw new Error('Not available yet.')
  const { error } = await (db() as unknown as SupabaseClient).rpc('review_organization_seen', { p_org_id: orgId, p_decision: decision, p_reason: reason ?? null, p_seen_org: seen.org, p_seen_private: seen.priv })
  if (error) throw toAppError(error)
}
