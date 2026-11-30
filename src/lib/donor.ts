import type { SupabaseClient } from '@supabase/supabase-js'
import { db } from './supabase'
import { toAppError } from './errors'
import { districtsOf, regionsOf } from './places'

/** Donor counts and requests need proposals wk25 and wk26, and a retention decision. Keep this false until then. */
export const DONOR_V2_LIVE: boolean = false

export const DONOR_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const
export type DonorRequest = { id: string; blood_group: string; district: string; note: string; needed_by: string; closed_at: string | null }
export type InboxItem = { request_id: string; first_name: string; blood_group: string; district: string; note: string; needed_by: string; status: 'pending' | 'accepted' }
export type DonorContact = { first_name: string; contact: string }

export const DONOR_DISTRICTS = (regionsOf('BD') ?? []).flatMap((r) => districtsOf('BD', r.code) ?? []).sort((a, b) => a.name.localeCompare(b.name))
export const districtName = (code: string) => DONOR_DISTRICTS.find((d) => d.code === code)?.name ?? code
/** The calendar of the requests (Bangladesh), as in the database. */
export const dhakaDate = (ms: number, addDays = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(new Date(ms + addDays * 86_400_000))
export function requestProblem(note: string, neededBy: string, now: number): string | null {
  const n = note.trim().length
  if (n < 10 || n > 300) return 'Write 10 to 300 characters.'
  return neededBy >= dhakaDate(now) && neededBy <= dhakaDate(now, 14) ? null : 'Choose a date in the next 14 days.'
}
export function contactProblem(v: string): string | null {
  const n = v.trim().length
  return n < 5 || n > 120 ? 'Write 5 to 120 characters.' : null
}

const raw = () => db() as unknown as SupabaseClient
async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!DONOR_V2_LIVE) throw new Error('Not available yet.')
  const { data, error } = await raw().rpc(fn, args)
  if (error) throw toAppError(error)
  return data as T
}
export const getDonorCount = (blood: string, district: string) => call<number>('donor_count', { p_blood: blood, p_district: district })
export const createDonorRequest = (blood: string, district: string, note: string, neededBy: string) => call<string>('create_donor_request', { p_blood: blood, p_district: district, p_note: note, p_needed_by: neededBy })
export const respondDonorRequest = (id: string, accept: boolean, contact: string | null) => call<unknown>('respond_donor_request', { p_request_id: id, p_accept: accept, p_contact: contact })
export const closeDonorRequest = (id: string) => call<unknown>('close_donor_request', { p_request_id: id })
export const getDonorInbox = () => call<InboxItem[]>('my_donor_inbox')
export const getDonorContacts = (id: string) => call<DonorContact[]>('my_donor_contacts', { p_request_id: id })
export async function getOpenRequest(userId: string): Promise<DonorRequest | null> {
  if (!DONOR_V2_LIVE) return null
  const { data, error } = await raw().from('donor_requests').select('id, blood_group, district, note, needed_by, closed_at').eq('requester_id', userId).is('closed_at', null).maybeSingle()
  if (error) throw toAppError(error)
  return data as DonorRequest | null
}
