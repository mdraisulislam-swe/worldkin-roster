import type { SupabaseClient } from '@supabase/supabase-js'
import { db } from './supabase'
import { toAppError } from './errors'
import { uploadImage } from './platform'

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

/**
 * What happened to a file that is no longer used:
 * none = there was no file; deleted = Storage confirmed it; kept = not provably ours to delete, or still
 * in use; failed = we tried, but Storage did not confirm it.
 */
export type OldFile = 'none' | 'deleted' | 'kept' | 'failed'

/** True if a row this person can see still shows the file. `_` in a path only matches more, never less. */
async function isReferenced(path: string): Promise<boolean> {
  const like = `%/avatars/${path}%`
  const uses: [string, string][] = [['organizations', 'logo_url'], ['profiles', 'avatar_url']]
  if (MEDIA_V2_LIVE) uses.push(['organizations', 'cover_url'], ['opportunities', 'banner_url'])
  for (const [table, column] of uses) {
    const { data, error } = await raw().from(table).select('id').like(column, like).limit(1)
    if (error || !data) throw toAppError(error) // unknown is not safe
    if (data.length > 0) return true
  }
  return false
}

/**
 * Deletes a replaced or removed image, only when it is safe. Call it AFTER the row no longer shows the file.
 * The URL must be exactly this project's public URL of a file this app made inside `folder` (the person's own,
 * or the organization being edited): a logo URL is free text, so it may name someone else's file.
 * A shared (organization) file is also kept while anything visible still shows it. A person may always delete
 * a photo in their own folder. Storage policies still decide; this only prevents mistakes.
 */
export async function deleteOldImage(url: string | null | undefined, folder: string, kind: 'own' | 'shared'): Promise<OldFile> {
  if (!url) return 'none'
  const path = avatarsPath(url)
  if (!path || !new RegExp(`^${folder}/\\d{10,16}\\.(png|jpeg|webp)$`).test(path)) return 'kept'
  try {
    const bucket = raw().storage.from('avatars')
    if (bucket.getPublicUrl(path).data.publicUrl !== url) return 'kept'
    if (kind === 'shared' && (await isReferenced(path))) return 'kept'
  } catch {
    return 'kept'
  }
  try {
    // Storage RETURNS errors, and an empty list when a policy refuses; only a listed file was deleted.
    const { data, error } = await raw().storage.from('avatars').remove([path])
    return !error && (data ?? []).some((f) => f.name === path) ? 'deleted' : 'failed'
  } catch {
    return 'failed'
  }
}

type ImageChange = {
  folder: string
  kind: 'own' | 'shared'
  old: string | null | undefined
  /** Saves the new URL; must reject unless the row really changed. */
  link: (url: string | null) => Promise<void>
}
/** Upload, then save, then (only after a confirmed save) remove the previous file. */
export async function replaceImage(file: File, { folder, kind, old, link }: ImageChange): Promise<OldFile> {
  const url = await uploadImage(folder, file)
  await link(url)
  return old === url ? 'none' : deleteOldImage(old, folder, kind)
}
export async function removeImage({ folder, kind, old, link }: ImageChange): Promise<OldFile> {
  await link(null)
  return deleteOldImage(old, folder, kind)
}

/** The outcome in plain words; success is claimed only for what was confirmed. */
export function imageOutcome(action: 'save' | 'remove', oldFile: OldFile): { tone: 'success' | 'warning'; text: string } {
  const done = action === 'save' ? 'Image saved' : 'Image removed'
  const file = action === 'save' ? 'the previous file' : 'the file'
  if (oldFile === 'kept') return { tone: 'warning', text: `${done}, but ${file} was not deleted because it may belong to someone else or still be in use.` }
  if (oldFile === 'failed') return { tone: 'warning', text: `${done}, but we could not confirm that ${file} was deleted. Anyone with its link may still be able to open it.` }
  return { tone: 'success', text: `${done}.` }
}

/** While wk13 is not live its cards explain a pending database update, which only platform administrators need to see. */
export function showMediaCard(isPlatformAdmin: boolean, live: boolean = MEDIA_V2_LIVE): boolean {
  return live || isPlatformAdmin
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
