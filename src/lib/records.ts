import type { SupabaseClient } from '@supabase/supabase-js'
import { db } from './supabase'
import { toAppError } from './errors'
import { CHECK_KINDS, type CheckKind } from './trust'
import type { Enums } from './database.types'

/** Shared links and public checks need proposals wk21 and wk24. Keep this false until both are applied. */
export const RECORDS_V2_LIVE: boolean = false
export const RECORD_CHECK_PATH = '/record-check'

export type SharedEntry = { date: string; hours: number; opportunity: string; cause: Enums<'cause_category'>; organization: string; skills: string[] }
export type SharedRecord = { kind: 'passport' | 'certificate'; name: string; hours: number; checked_at: string; entries: SharedEntry[] }
export type RecordShare = { id: string; participation_id: string | null; expires_at: string | null; created_at: string }
export type PublicCheck = { kind: CheckKind; checked_on: string }
/** What each check does not mean, always shown next to it. */
export const CHECK_LIMITS: Record<CheckKind, string> = {
  group_confirmed: 'The group confirmed this representative. It does not mean legally registered or safe.',
  registration_reviewed: 'A document was seen. It was not confirmed with the government register.',
  safeguarding_reviewed: 'A policy was seen. It does not mean background checks were done.',
}
export const checkLabel = (k: CheckKind) => CHECK_KINDS[k]

const raw = () => db() as unknown as SupabaseClient
async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  if (!RECORDS_V2_LIVE) throw new Error('Not available yet.')
  const { data, error } = await raw().rpc(fn, args)
  if (error) throw toAppError(error)
  return data as T
}
export const createShare = (participationId: string | null, days: number | null) => call<{ token: string }>('create_record_share', { p_participation_id: participationId, p_days: days })
export const revokeShare = (id: string) => call<unknown>('revoke_record_share', { p_share_id: id })
export const getSharedRecord = (token: string) => call<SharedRecord | null>('shared_record', { p_token: token })
export const getPublicChecks = (orgId: string) => call<PublicCheck[]>('public_org_checks', { p_org_id: orgId })
export async function getMyShares(userId: string): Promise<RecordShare[]> {
  if (!RECORDS_V2_LIVE) return []
  const { data, error } = await raw().from('record_shares').select('id, participation_id, expires_at, created_at').eq('volunteer_id', userId).is('revoked_at', null)
  if (error) throw toAppError(error)
  return (data ?? []) as RecordShare[]
}

/** The secret is in the fragment, which browsers never send to a server. */
export const shareUrl = (origin: string, token: string) => `${origin}${RECORD_CHECK_PATH}#${token}`
export const readShareToken = (hash: string): string | null => /^#[0-9a-f]{64}$/.test(hash) ? hash.slice(1) : null

/** One CSV cell. Text that a spreadsheet would run as a formula is neutralized. */
export function csvCell(v: string | number): string {
  const s = typeof v === 'number' ? String(v) : /^[=+\-@\t\r]/.test(v) ? `'${v}` : v
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}
export function recordCsv(rows: { date: string; opportunity: string; organization: string; hours: number }[]): string {
  return [['Date', 'Opportunity', 'Organization', 'Verified hours'], ...rows.map((r) => [r.date, r.opportunity, r.organization, r.hours])].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
export function downloadCsv(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
