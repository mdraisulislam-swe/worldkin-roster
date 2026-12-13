import { CAUSE_PHOTOS, type CausePhoto } from './causeImages'
import { CAUSE_LABELS } from './format'
import type { Enums } from './database.types'
import { VIDEOS, type VideoItem } from './siteContent'
import { youtubeUrl, type PublishedMedia } from './featuredVideo'
import { parseVideoUrl } from './video'

/**
 * Stories & media content model. Three orientation slots are written by the Worldkin team (siteContent); their
 * video appears only once a real link exists. The "platform" slot uses the published featured video when an admin
 * has set one. Photos are licensed illustrative stock, always labelled as such — never presented as real activities.
 */
export type MediaState = 'published' | 'soon' | 'unavailable'
export type MediaSlot = VideoItem & { kicker: string; photo: CausePhoto; outline: string[] }

const META: Record<VideoItem['category'], { kicker: string; photo: CausePhoto; outline: string[] }> = {
  platform: { kicker: 'About the platform', photo: CAUSE_PHOTOS.social_welfare,
    outline: ['What Worldkin Roster is', 'Approved organizations', 'Finding and joining opportunities', 'Capacity-safe shifts', 'Hours confirmed by organizations'] },
  volunteer: { kicker: 'For volunteers', photo: CAUSE_PHOTOS.education,
    outline: ['Finding opportunities', 'Applying and accepting offers', 'Taking part in a shift', 'Building your experience passport'] },
  organization: { kicker: 'For organizations', photo: CAUSE_PHOTOS.community_development,
    outline: ['Approval and onboarding', 'Publishing opportunities', 'Selecting applicants', 'Managing shifts and recording attendance'] },
}

export function mediaSlots(published: PublishedMedia[] = []): MediaSlot[] {
  const featured = published.find((m) => m.kind === 'video' && m.is_featured && m.youtube_id)
  return VIDEOS.map((v) => ({
    ...v, ...META[v.category],
    url: v.category === 'platform' && featured ? youtubeUrl(featured.youtube_id!) : v.url,
  }))
}

export function mediaState(url: string): MediaState {
  const k = parseVideoUrl(url).kind
  return k === 'youtube' || k === 'file' ? 'published' : k === 'none' ? 'soon' : 'unavailable'
}

/** Published items other than the featured video (which already fills the platform slot). */
export const extraMedia = (published: PublishedMedia[]) => published.filter((m) => !(m.kind === 'video' && m.is_featured))

export type GalleryPhoto = CausePhoto & { cause: Enums<'cause_category'>; label: string }
const GALLERY_CAUSES: Enums<'cause_category'>[] = ['environment', 'education', 'humanitarian', 'food_security', 'disaster_response', 'community_development', 'health', 'climate', 'social_welfare']
export const GALLERY: GalleryPhoto[] = GALLERY_CAUSES.map((c) => ({ ...CAUSE_PHOTOS[c], cause: c, label: CAUSE_LABELS[c] }))

export const MODERATION_STEPS: [string, string][] = [
  ['Organization uploads', 'Approved organizations submit media'],
  ['Consent check', 'Consent records confirmed for people shown'],
  ['Moderation', 'A moderator reviews each item'],
  ['Published', 'Only then does it appear here'],
]
