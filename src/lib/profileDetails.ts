import type { SupabaseClient } from '@supabase/supabase-js'
import { db } from './supabase'
import { AppError, toAppError } from './errors'
import { districtsOf, regionsOf } from './places'

/** Profile details and donor choice need proposal wk25. Keep this false until it is applied. */
export const PROFILE_V2_LIVE: boolean = false

export const BLOOD_CHOICES = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'unknown'] as const
export const EMPLOYMENT = { student: 'Student', employed: 'Employed', self_employed: 'Self-employed', entrepreneur: 'Entrepreneur', freelancer: 'Freelancer', unemployed: 'Unemployed' } as const
export type Employment = keyof typeof EMPLOYMENT
type Visibility = 'private' | 'organizations'
export type Details = {
  region: string | null; district: string | null; area: string | null; employment_status: Employment | null
  institution: string | null; department: string | null; program: string | null; study_level: string | null
  job_title: string | null; industry: string | null; workplace: string | null
  blood_group: (typeof BLOOD_CHOICES)[number] | null; show_background: Visibility; show_blood_group: Visibility
}
export const EMPTY_DETAILS: Details = { region: null, district: null, area: null, employment_status: null, institution: null, department: null, program: null, study_level: null, job_title: null, industry: null, workplace: null, blood_group: null, show_background: 'private', show_blood_group: 'private' }
export const STUDY_FIELDS = ['institution', 'department', 'program', 'study_level'] as const
export const WORK_FIELDS = ['job_title', 'industry', 'workplace'] as const
export const hasStudy = (e: string) => e === 'student'
export const hasWork = (e: string) => ['employed', 'self_employed', 'entrepreneur', 'freelancer'].includes(e)
const MAX: Partial<Record<keyof Details, number>> = { region: 80, district: 80, area: 80, institution: 160, department: 120, program: 120, study_level: 60, job_title: 120, industry: 120, workplace: 160 }

/** Reads the form. Fields that do not fit the chosen status, or the country, are cleared, not kept out of sight. */
export function readDetails(f: FormData, country: string | null): { ok: true; value: Details } | { ok: false; errors: Record<string, string> } {
  const text = (k: string) => String(f.get(k) ?? '').trim() || null
  const v: Details = { ...EMPTY_DETAILS }, errors: Record<string, string> = {}
  const status = text('employment_status')
  if (status && status in EMPLOYMENT) v.employment_status = status as Employment
  const keep = [...(hasStudy(status ?? '') ? STUDY_FIELDS : []), ...(hasWork(status ?? '') ? WORK_FIELDS : []), ...(country ? (['region', 'district', 'area'] as const) : [])]
  for (const k of keep) { v[k] = text(k); if ((v[k]?.length ?? 0) > (MAX[k] ?? 0)) errors[k] = `At most ${MAX[k]} characters` }
  const regions = regionsOf(country)
  if (regions && v.region && !regions.some((r) => r.code === v.region)) errors.region = 'Choose from the list'
  if (regions && v.district && !districtsOf(country, v.region)?.some((d) => d.code === v.district)) errors.district = 'Choose a district of this division'
  if (!v.region && (v.district || v.area)) errors.region = 'Needed for a district or area'
  const blood = text('blood_group')
  if (blood) { if ((BLOOD_CHOICES as readonly string[]).includes(blood)) v.blood_group = blood as Details['blood_group']; else errors.blood_group = 'Choose from the list' }
  v.show_background = f.get('show_background') === 'on' ? 'organizations' : 'private'
  v.show_blood_group = f.get('show_blood_group') === 'on' && v.blood_group ? 'organizations' : 'private'
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: v }
}
/** Same rule as the database. */
export const canBeDonor = (d: Details, country: string | null | undefined) => country === 'BD' && /^BD-\d\d$/.test(d.district ?? '') && !!d.blood_group && d.blood_group !== 'unknown'

const raw = () => db() as unknown as SupabaseClient
const live = () => { if (!PROFILE_V2_LIVE) throw new Error('Not available yet.') }
export async function getDetails(userId: string): Promise<{ details: Details; donor: boolean }> {
  live()
  const [d, a] = await Promise.all([
    raw().from('volunteer_details').select(Object.keys(EMPTY_DETAILS).join(', ')).eq('user_id', userId).maybeSingle(),
    raw().from('donor_availability').select('available').eq('user_id', userId).maybeSingle(),
  ])
  if (d.error || a.error) throw toAppError(d.error ?? a.error)
  return { details: { ...EMPTY_DETAILS, ...((d.data ?? {}) as Partial<Details>) }, donor: (a.data as { available?: boolean } | null)?.available === true }
}
export async function saveDetails(userId: string, v: Details) {
  live()
  // Update first (the key is not updatable); insert only when no row exists yet.
  const upd = await raw().from('volunteer_details').update(v).eq('user_id', userId).select('user_id')
  if (upd.error) throw toAppError(upd.error)
  if ((upd.data ?? []).length === 1) return
  const ins = await raw().from('volunteer_details').insert({ user_id: userId, ...v }).select('user_id')
  if (ins.error) throw toAppError(ins.error)
  if ((ins.data ?? []).length !== 1) throw new AppError('This was not saved. Reload the page and try again.', 'NOT_SAVED')
}
/** Turning on is the person's own statement to be 18 or over; the dialog asks for it. */
export async function setDonorAvailable(on: boolean) {
  live()
  const { error } = await raw().rpc('set_donor_available', { p_on: on, p_adult: on })
  if (error) throw toAppError(error)
}
export async function getApplicantBackground(applicationId: string): Promise<Partial<Details>> {
  live()
  const { data, error } = await raw().rpc('applicant_background', { p_application_id: applicationId })
  if (error) throw toAppError(error)
  return (data ?? {}) as Partial<Details>
}
