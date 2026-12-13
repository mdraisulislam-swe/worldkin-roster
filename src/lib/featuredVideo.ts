import type { SupabaseClient } from '@supabase/supabase-js'
import { unwrap } from './errors'
import { db } from './supabase'
import { parseVideoUrl } from './video'

/** The one featured video on the home page (table media_items). RLS decides: everyone reads published rows, only platform admins write. */
export type FeaturedVideo = { id: string; title: string; description: string | null; youtube_id: string; link_url: string | null; status: 'draft' | 'published' }
export type FeaturedVideoInput = { url: string; title: string; description: string; link: string }
export type FeaturedVideoFields = Pick<FeaturedVideo, 'title' | 'description' | 'youtube_id' | 'link_url'>

// media_items is not in the generated types yet.
const table = () => (db() as unknown as SupabaseClient).from('media_items')
const COLS = 'id, title, description, youtube_id, link_url, status'

export const youtubeUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`
/** Same rule as the database check: a page of this site, or an https address. */
export const isSafeLink = (s: string) => s.length <= 300 && (/^\/[A-Za-z0-9][A-Za-z0-9/_?=&.-]*$/.test(s) || /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[^\s]*)?$/.test(s))

export async function getFeaturedVideo(): Promise<FeaturedVideo | null> {
  const row = unwrap(await table().select(COLS).eq('kind', 'video').eq('is_featured', true).eq('status', 'published').limit(1).maybeSingle()) as FeaturedVideo | null
  return row && parseVideoUrl(youtubeUrl(row.youtube_id)).kind === 'youtube' ? row : null
}

/** Admin: the published one, otherwise the newest draft. */
export async function getFeaturedVideoForAdmin(): Promise<FeaturedVideo | null> {
  return unwrap(await table().select(COLS).eq('kind', 'video').eq('is_featured', true)
    .order('status', { ascending: false }).order('updated_at', { ascending: false }).limit(1).maybeSingle()) as FeaturedVideo | null
}

export function checkFeaturedVideo(i: FeaturedVideoInput): { errors: Partial<Record<keyof FeaturedVideoInput, string>>; fields: FeaturedVideoFields | null } {
  const src = parseVideoUrl(i.url), title = i.title.trim(), description = i.description.trim(), link = i.link.trim()
  const errors: Partial<Record<keyof FeaturedVideoInput, string>> = {}
  if (src.kind !== 'youtube') errors.url = 'Enter a full YouTube link, for example https://www.youtube.com/watch?v=…'
  if (title.length < 3 || title.length > 120) errors.title = 'Use 3 to 120 characters.'
  if (description.length > 500) errors.description = 'Use at most 500 characters.'
  if (link && !isSafeLink(link)) errors.link = 'Use a page of this site, such as /explore, or a full https:// address.'
  if (src.kind !== 'youtube' || Object.keys(errors).length > 0) return { errors, fields: null }
  return { errors, fields: { title, description: description || null, youtube_id: src.id, link_url: link || null } }
}

/** Updates the one row, or creates it the first time. */
export async function saveFeaturedVideo(id: string | null, fields: FeaturedVideoFields, status: FeaturedVideo['status']): Promise<void> {
  const row = { ...fields, kind: 'video', is_featured: true, status }
  unwrap(await (id ? table().update(row).eq('id', id) : table().insert(row)).select('id').single())
}

/** Published items for /media (RLS returns only published rows to the public). Stories always carry an image. */
export type PublishedMedia = {
  id: string; kind: 'video' | 'story'; title: string; description: string | null; youtube_id: string | null
  thumbnail_url: string | null; link_url: string | null; is_featured: boolean
}
export async function listPublishedMedia(): Promise<PublishedMedia[]> {
  const rows = unwrap(await table().select('id, kind, title, description, youtube_id, thumbnail_url, link_url, is_featured')
    .eq('status', 'published').order('display_order', { ascending: true }).order('created_at', { ascending: false }).limit(48)) as PublishedMedia[] | null
  // A video row is only kept with a valid YouTube id; a story only with a safe link.
  return (rows ?? []).filter((r) => r.kind === 'video'
    ? !!r.youtube_id && parseVideoUrl(youtubeUrl(r.youtube_id)).kind === 'youtube'
    : !!r.thumbnail_url && (!r.link_url || isSafeLink(r.link_url)))
}
