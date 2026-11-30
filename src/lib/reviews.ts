import type { SupabaseClient } from '@supabase/supabase-js'
import { db } from './supabase'
import { toAppError } from './errors'

/**
 * Private reviews need proposal wk23 (owner decision 2026-11-30). Keep this false until it is applied, so that no text
 * promises privacy before the database gives it.
 */
export const REVIEWS_V2_LIVE: boolean = false
export const MIN_REVIEWERS = 5

export type OrgRating = { average: number | null; reviewers: number }

/** Null when nothing is shown: fewer than five people, or an organization that is not public. */
export function toOrgRating(raw: unknown): OrgRating | null {
  const r = raw as { average?: unknown; reviewers?: unknown } | null
  if (!r || r.average === null || r.average === undefined) return null
  const average = Number(r.average), reviewers = Number(r.reviewers)
  return Number.isFinite(average) && average >= 1 && average <= 5 && Number.isInteger(reviewers) && reviewers >= MIN_REVIEWERS ? { average, reviewers } : null
}
export async function getOrgRating(orgId: string): Promise<OrgRating | null> {
  if (!REVIEWS_V2_LIVE) return null
  const { data, error } = await (db() as unknown as SupabaseClient).rpc('org_rating', { p_org_id: orgId })
  if (error) throw toAppError(error)
  return toOrgRating(data)
}

/** Words that promise who reads a review. They follow the switch. */
export const reviewText = (live: boolean = REVIEWS_V2_LIVE) => live
  ? { comment: 'Comment (optional, private)', hint: 'Only Worldkin administrators read it. The organization sees neither your comment nor your name.', button: 'Send feedback', done: 'Thank you. Your feedback was sent privately.' }
  : { comment: 'Comment (optional, public)', hint: undefined, button: 'Publish feedback', done: 'Thank you — your feedback is published on the organization’s page (first name only).' }
