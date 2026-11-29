import type { SupabaseClient } from '@supabase/supabase-js'
import { db } from './supabase'
import { toAppError } from './errors'

const raw = () => db() as unknown as SupabaseClient

/**
 * Profile & branding media (wk13). Profile photos and organization logos use existing columns and work now.
 * Blood group, organization cover and event banner need the reviewed migration
 * supabase/proposals/wk13_profile_media.sql — keep this false until it is applied, so no request ever
 * touches a column that does not exist yet.
 */
export const MEDIA_V2_LIVE = false

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const
export type BloodGroup = (typeof BLOOD_GROUPS)[number]
export const isBloodGroup = (v: unknown): v is BloodGroup => typeof v === 'string' && (BLOOD_GROUPS as readonly string[]).includes(v)

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const
export const IMAGE_MAX_BYTES = 2 * 1024 * 1024

/** Same limits as the `avatars` bucket (2 MB; PNG, JPEG, WebP). Returns an error message or null. */
export function validateImage(file: Pick<File, 'type' | 'size'> | null | undefined): string | null {
  if (!file) return 'Choose an image.'
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) return 'Use a PNG, JPEG or WebP image.'
  if (file.size === 0) return 'This file is empty.'
  if (file.size > IMAGE_MAX_BYTES) return 'Images must be 2 MB or smaller.'
  return null
}

const PUBLIC_PREFIX = '/storage/v1/object/public/avatars/'
/** Storage path (`<folder>/<file>`) of an image in the public avatars bucket, or null for any other URL. */
export function avatarsPath(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    const i = u.pathname.indexOf(PUBLIC_PREFIX)
    if (i < 0) return null
    const path = decodeURIComponent(u.pathname.slice(i + PUBLIC_PREFIX.length))
    return /^[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/.test(path) ? path : null
  } catch { return null }
}

/** Best-effort delete of a replaced/removed image. Storage policies only allow the owner's folder. */
export async function deleteAvatarsObject(url: string | null | undefined) {
  const path = avatarsPath(url)
  if (!path) return
  try { await raw().storage.from('avatars').remove([path]) } catch { /* the reference is already cleared; orphan files are harmless */ }
}

// Private blood group (profile_private: owner and platform admins only).
export async function getMyBloodGroup(userId: string): Promise<BloodGroup | null> {
  if (!MEDIA_V2_LIVE) return null
  const { data, error } = await raw().from('profile_private').select('blood_group').eq('id', userId).maybeSingle()
  if (error) throw toAppError(error)
  const v = (data as { blood_group?: unknown } | null)?.blood_group
  return isBloodGroup(v) ? v : null
}
export async function saveMyBloodGroup(userId: string, value: BloodGroup | null) {
  if (!MEDIA_V2_LIVE) throw new Error('Blood group is not available yet.')
  // Update first (column grant: blood_group); insert only when the private row does not exist yet.
  const upd = await raw().from('profile_private').update({ blood_group: value }).eq('id', userId).select('id')
  if (upd.error) throw toAppError(upd.error)
  if ((upd.data ?? []).length > 0) return
  const ins = await raw().from('profile_private').insert({ id: userId, blood_group: value })
  if (ins.error && (ins.error as { code?: string }).code !== '23505') throw toAppError(ins.error)
  if (ins.error) { // a parallel save created the row first
    const again = await raw().from('profile_private').update({ blood_group: value }).eq('id', userId)
    if (again.error) throw toAppError(again.error)
  }
}
