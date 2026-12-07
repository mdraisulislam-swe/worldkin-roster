import type { SupabaseClient } from '@supabase/supabase-js'
import { AppError, toAppError, unwrap } from './errors'
import { cleanImage } from './imageClean'
import type { OldFile } from './media'
import { db } from './supabase'

/** Off until wk32 is applied and the release is approved (Final QA). */
export const PARTNERS_V2_LIVE: boolean = false

export type Relationship = 'current' | 'past' | 'collaborator'
export const RELATIONSHIP_LABELS: Record<Relationship, string> = { current: 'Current partner', past: 'Past partner', collaborator: 'Collaborator' }
export type Partner = {
  id: string; name: string; website_url: string | null; logo_url: string | null
  relationship: Relationship | null; display_order: number; is_active: boolean; is_confirmed: boolean
}
export type PartnerInput = { name: string; website: string; relationship: string; order: string }
export type PartnerFields = { name: string; website_url: string | null; relationship: Relationship; display_order: number }

const BUCKET = 'partner-logos'
const LOGO_SIDE = 480
const raw = () => db() as unknown as SupabaseClient
const table = () => raw().from('partners')
const COLS = 'id, name, website_url, logo_url, relationship, display_order, is_active, is_confirmed'

/** Only shown and confirmed partners, each with its status. */
export async function getPublicPartners(): Promise<Partner[]> {
  if (!PARTNERS_V2_LIVE) return []
  const rows = unwrap(await table().select(COLS).eq('is_active', true).eq('is_confirmed', true).order('display_order').order('name').limit(40)) as Partner[]
  return rows.filter((p) => p.logo_url && p.relationship && p.relationship in RELATIONSHIP_LABELS)
}

export const getAllPartners = async () => unwrap(await table().select(COLS).order('display_order').order('name').limit(200)) as Partner[]

export const isWebAddress = (s: string) => s.length <= 300 && /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[^\s]*)?$/.test(s)

export function checkPartner(i: PartnerInput): { errors: Partial<Record<keyof PartnerInput, string>>; fields: PartnerFields | null } {
  const name = i.name.trim(), website = i.website.trim(), order = Number(i.order)
  const errors: Partial<Record<keyof PartnerInput, string>> = {}
  if (name.length < 2 || name.length > 120) errors.name = 'Use 2 to 120 characters.'
  if (website && !isWebAddress(website)) errors.website = 'Use a full https:// address.'
  if (!(i.relationship in RELATIONSHIP_LABELS)) errors.relationship = 'Choose the relationship.'
  if (!i.order.trim() || !Number.isInteger(order) || order < 0 || order > 10000) errors.order = 'Use a whole number from 0 to 10000.'
  if (Object.keys(errors).length > 0) return { errors, fields: null }
  return { errors, fields: { name, website_url: website || null, relationship: i.relationship as Relationship, display_order: order } }
}

/** New partners start hidden: the database decides that, whatever is sent. */
export async function addPartner(fields: PartnerFields) { unwrap(await table().insert(fields).select('id').single()) }
const change = async (id: string, v: Record<string, unknown>) => { unwrap(await table().update(v).eq('id', id).select('id').single()) }
export const updatePartner = (id: string, fields: PartnerFields) => change(id, fields)
/** The administrator's confirmation is part of publishing, never a separate step. */
export const publishPartner = (id: string, confirmed: boolean) => {
  if (!confirmed) throw new AppError('Confirm the partnership and the logo first.', 'NOT_CONFIRMED')
  return change(id, { is_active: true, is_confirmed: true })
}
export const hidePartner = (id: string) => change(id, { is_active: false })

async function removeLogo(id: string, url: string | null): Promise<OldFile> {
  if (!url) return 'none'
  const path = url.split(`/${BUCKET}/`)[1] ?? ''
  if (!new RegExp(`^${id}/\\d{10,16}\\.(png|jpeg|webp)$`).test(path) || raw().storage.from(BUCKET).getPublicUrl(path).data.publicUrl !== url) return 'kept'
  const { data, error } = await raw().storage.from(BUCKET).remove([path])
  return !error && (data ?? []).some((f) => f.name === path) ? 'deleted' : 'failed'
}

/** Upload, then save, then remove the previous file. A shown partner is hidden again by the database. */
export async function saveLogo(p: Partner, original: File): Promise<OldFile> {
  const file = await cleanImage(original, LOGO_SIDE)
  const path = `${p.id}/${Date.now()}.${file.type.split('/')[1]}`
  const { error } = await raw().storage.from(BUCKET).upload(path, file, { upsert: false, contentType: file.type })
  if (error) throw toAppError(error)
  await change(p.id, { logo_url: raw().storage.from(BUCKET).getPublicUrl(path).data.publicUrl })
  return removeLogo(p.id, p.logo_url)
}

export async function deletePartner(p: Partner): Promise<OldFile> {
  unwrap(await table().delete().eq('id', p.id).select('id').single())
  return removeLogo(p.id, p.logo_url)
}
