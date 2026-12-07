import type { SupabaseClient } from '@supabase/supabase-js'
import { dhakaDate } from './donor'
import { toAppError } from './errors'
import { locate } from './geo'
import { districtsOf, regionsOf } from './places'
import { db } from './supabase'

/** Off until wk25, wk26, wk34 and wk35 are applied, the law and the texts are reviewed, retention is decided, and the release is approved. */
export const DONOR_NETWORK_LIVE: boolean = false

export type DonorStatus = 'pending' | 'approved' | 'rejected' | 'suspended'
export type RequestStatus = 'pending' | 'active' | 'rejected' | 'fulfilled' | 'expired' | 'cancelled'
export type RequesterType = 'facility' | 'organization' | 'representative'
type RequestBase = { id: string; blood_group: string; district: string; area: string; units: number; facility: string; needed_by: string; needed_time: string; note: string }
export type MyRequest = RequestBase & { status: RequestStatus; review_note: string | null }
export type InboxRequest = RequestBase & { answer: 'pending' | 'accepted'; requester_type: RequesterType; org: string | null }
export type DonorState = {
  settings: { min_age: number; max_age: number; min_count: number; consent_version: string }
  account_verified: boolean; blood_group: string | null; district: string | null; available: boolean; can_browse: boolean
  profile: { status: DonorStatus; birth_date: string; age_verified: boolean; contact_verified: boolean; review_note: string | null } | null
  consent: { version: string; granted_at: string } | null
  requests: MyRequest[]; inbox: InboxRequest[]
  activity: { blood_group: string; district: string; needed_by: string; answer: 'accepted' | 'declined' | 'withdrawn'; status: RequestStatus }[]
}
export type DonorArea = { district: string; blood_group: string; at_least: number }
export type BoardDonor = { user_id: string; name: string; birth_date: string; blood_group: string | null; district: string | null; status: DonorStatus; age_verified: boolean; contact_verified: boolean; review_note: string | null; account_verified: boolean; created_at: string; consent_version: string | null; consent_at: string | null }
export type BoardRequest = RequestBase & { status: RequestStatus; urgency: Urgency; reason: Reason; requester: string; requester_type: RequesterType; org: string | null; relation: string | null; contact: string | null; review_note: string | null; created_at: string }
export type BoardReport = { id: string; request_id: string; reason: string; created_at: string; handled_at: string | null }
export type Board = { donors: BoardDonor[]; requests: BoardRequest[]; reports: BoardReport[]; history: { at: string; actor: string | null; action: string; type: string; id: string | null }[] }

export const STATUS_TEXT: Record<RequestStatus, string> = { pending: 'Waiting for verification', active: 'Verified and active', rejected: 'Not verified', fulfilled: 'Fulfilled', expired: 'Expired', cancelled: 'Cancelled' }
export type Urgency = 'urgent' | 'soon' | 'planned'
export type Reason = 'surgery' | 'childbirth' | 'regular' | 'accident' | 'other'
export const URGENCY_TEXT: Record<Urgency, string> = { urgent: 'Urgent', soon: 'Soon', planned: 'Planned' }
/** Broad kinds of need, never a diagnosis. */
export const REASON_TEXT: Record<Reason, string> = { surgery: 'Operation', childbirth: 'Childbirth', regular: 'Regular transfusion', accident: 'Accident or sudden illness', other: 'Other need' }
export const REQUESTER_TEXT: Record<RequesterType, string> = { facility: 'Hospital or blood bank', organization: 'Organization', representative: 'Patient’s representative' }

const raw = () => db() as unknown as SupabaseClient
async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!DONOR_NETWORK_LIVE) throw new Error('Not available yet.')
  const { data, error } = await raw().rpc(fn, args)
  if (error) throw toAppError(error)
  return data as T
}
export const getDonorState = () => call<DonorState>('my_donor_state')
export const getDonorAreas = () => call<DonorArea[]>('donor_areas')
export const registerDonor = (v: { birth: string; blood: string; region: string; district: string; area: string; consent: string }) => call<unknown>('register_donor_area', { p_birth: v.birth, p_blood: v.blood, p_region: v.region, p_district: v.district, p_area: v.area, p_consent: v.consent })
export const setDonorActive = (on: boolean) => call<unknown>('set_donor_active', { p_on: on })
export const withdrawDonor = () => call<unknown>('withdraw_donor')
export type RequestInput = { blood: string; district: string; units: string; facility: string; area: string; date: string; time: string; type: string; org: string; relation: string; contact: string; note: string; urgency: string; reason: string }
export const submitRequest = (v: RequestInput) => call<string>('send_donor_request', {
  p_blood: v.blood, p_district: v.district, p_units: Number(v.units), p_facility: v.facility.trim(), p_area: v.area.trim(), p_needed_by: v.date, p_needed_time: v.time, p_type: v.type,
  p_org: v.type === 'representative' ? null : v.org, p_relation: v.type === 'representative' ? v.relation.trim() : null, p_contact: v.contact.trim(), p_note: v.note.trim(), p_urgency: v.urgency, p_reason: v.reason })
export const answerRequest = (id: string, answer: 'accept' | 'decline' | 'not_available', contact: string | null) => call<unknown>('answer_donor_request', { p_request_id: id, p_answer: answer, p_contact: contact })
export const finishRequest = (id: string, fulfilled: boolean) => call<unknown>('finish_donor_request', { p_request_id: id, p_fulfilled: fulfilled })
export const reportRequest = (id: string, reason: string) => call<unknown>('report_donor_request', { p_request_id: id, p_reason: reason })
export type DirectoryRow = { id: string; blood_group: string; units: number; district: string; area: string; needed_by: string; needed_time: string; urgency: Urgency; requester_type: RequesterType; status: RequestStatus; can_answer: boolean }
export type RequestDetail = DirectoryRow & { facility: string; reason: Reason; note: string; org: string | null; my_answer: 'pending' | 'accepted' | 'declined' | 'withdrawn' | null }
export const getDirectory = () => call<DirectoryRow[]>('donor_request_directory')
export const getRequestDetail = (id: string) => call<RequestDetail>('donor_request_detail', { p_request_id: id })
export const offerRequest = (id: string, contact: string) => call<unknown>('offer_donor_request', { p_request_id: id, p_contact: contact })
export const getContacts = (id: string) => call<{ first_name: string; contact: string }[]>('my_donor_contacts', { p_request_id: id })
export const getBoard = () => call<Board>('admin_donor_board')
export const reviewDonor = (user: string, decision: 'approve' | 'reject' | 'suspend' | 'reopen', age: boolean, contact: boolean, note: string | null) => call<unknown>('review_donor', { p_user: user, p_decision: decision, p_age: age, p_contact: contact, p_note: note })
export const reviewRequest = (id: string, approve: boolean, note: string | null) => call<unknown>('review_donor_request', { p_request_id: id, p_approve: approve, p_note: note })
export const handleReport = (id: string, cancel: boolean) => call<unknown>('handle_donor_report', { p_report_id: id, p_cancel_request: cancel })

/** Age on the calendar of Bangladesh. Only a first gate: an administrator confirms it, and it says nothing about health. */
export function ageOn(birth: string, now: number): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birth)) return null
  const [y, m, d] = dhakaDate(now).split('-').map(Number), [by, bm, bd] = birth.split('-').map(Number)
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0)
}
export const contactOk = (v: string) => v.trim().length >= 5 && v.trim().length <= 120 ? null : 'Write 5 to 120 characters.'
export function checkRequest(v: RequestInput, now: number): Partial<Record<keyof RequestInput, string>> {
  const e: Partial<Record<keyof RequestInput, string>> = {}, len = (s: string, a: number, b: number) => s.trim().length >= a && s.trim().length <= b, n = Number(v.units)
  if (!v.blood) e.blood = 'Choose the blood group.'
  if (!v.district) e.district = 'Choose the district.'
  if (!Number.isInteger(n) || n < 1 || n > 10) e.units = 'Use 1 to 10.'
  if (!len(v.facility, 3, 120)) e.facility = 'Write the hospital or facility.'
  if (!len(v.area, 2, 80)) e.area = 'Write the area.'
  if (!v.date || v.date < dhakaDate(now) || v.date > dhakaDate(now, 14)) e.date = 'Choose a date in the next 14 days.'
  if (!/^\d{2}:\d{2}/.test(v.time)) e.time = 'Choose a time.'
  if (!v.urgency) e.urgency = 'Choose the urgency.'
  if (!v.reason) e.reason = 'Choose the kind of need.'
  if (!v.type) e.type = 'Choose who you are.'
  if (v.type && v.type !== 'representative' && !v.org) e.org = 'Choose your approved organization.'
  if (v.type === 'representative' && !len(v.relation, 2, 60)) e.relation = 'Write your relationship to the patient.'
  if (!len(v.contact, 5, 120)) e.contact = 'Write 5 to 120 characters.'
  if (!len(v.note, 10, 300)) e.note = 'Write 10 to 300 characters.'
  return e
}

export const REGIONS = regionsOf('BD') ?? []
export const regionOf = (district: string) => REGIONS.find((r) => districtsOf('BD', r.code)?.some((d) => d.code === district))?.code ?? ''
/** One marker for a whole district, at a known city. A district without one is in the list only. */
export const districtPoint = (name: string) => { const p = locate(name, 'BD'); return p?.precision === 'city' ? p : null }
