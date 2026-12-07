import type { Enums } from './database.types'

/**
 * Home-page cover photos, used only when an opportunity/event has no uploaded `banner_url`, so real organization
 * images always win (and replace these automatically once an upload feature exists). They are licensed stock
 * photos illustrating the kind of work in general — never a picture of that organization or event.
 * Self-hosted 900×600 WebP, Unsplash License; credits in docs/evidence/homepage-demo-content-2026-12-08.md.
 */
export type CausePhoto = { src: string; alt: string }
type Cause = Enums<'cause_category'>

const P = (file: string, alt: string): CausePhoto => ({ src: `/home/causes/${file}.webp`, alt })

const PHOTO = {
  clothes: P('humanitarian', 'Hands sorting and folding donated clothes on a table'),
  hands: P('social-welfare', 'A circle of people in colourful sweaters joining hands'),
  flood: P('disaster-response', 'A traffic warning sign half submerged in flood water'),
  shelter: P('refugee-support', 'Aerial view of a large shelter camp after heavy rain'),
  language: P('language-support', 'A headset with a microphone beside a laptop'),
  food: P('food-security', 'Volunteers in masks packing paper bags of food under a tent'),
  health: P('health', 'A health worker checking an older man’s blood pressure'),
  reading: P('education', 'An adult reading with young children in a library'),
  classroom: P('education-2', 'A teacher speaking to students in a classroom'),
  cleanup: P('environment', 'Volunteers collecting litter into bags in a birch forest'),
  seedling: P('climate', 'Gloved hands planting a seedling in dark soil'),
  garden: P('community-development', 'People talking and tending plants in a community garden'),
  flowers: P('other', 'Three people planting flowers in a bed beside a brick wall'),
}

/** Photos per cause, best first; later ones are used so neighbouring cards of the same cause do not repeat. */
const BY_CAUSE: Record<Cause, CausePhoto[]> = {
  humanitarian: [PHOTO.clothes, PHOTO.hands],
  conflict_relief: [PHOTO.hands, PHOTO.clothes],
  disaster_response: [PHOTO.flood],
  refugee_support: [PHOTO.shelter, PHOTO.language],
  food_security: [PHOTO.food],
  health: [PHOTO.health],
  education: [PHOTO.reading, PHOTO.classroom],
  environment: [PHOTO.cleanup, PHOTO.seedling],
  climate: [PHOTO.seedling, PHOTO.cleanup],
  community_development: [PHOTO.garden, PHOTO.flowers],
  social_welfare: [PHOTO.hands, PHOTO.garden],
  other: [PHOTO.flowers, PHOTO.hands],
}

/** Title words that describe the work more precisely than the cause does (e.g. a remote interpreting role). */
const BY_TITLE: [RegExp, CausePhoto][] = [
  [/interpret|translat|hotline|language|helpline/i, PHOTO.language],
  [/cloth|winter|blanket|garment/i, PHOTO.clothes],
  [/food|meal|parcel|ration/i, PHOTO.food],
  [/health|medical|clinic|blood/i, PHOTO.health],
  [/flood|cyclone|disaster/i, PHOTO.flood],
  [/tree|mangrove|seedling|planting/i, PHOTO.seedling],
  [/clean-?up|litter/i, PHOTO.cleanup],
  [/teach|tutor|school|classroom/i, PHOTO.classroom],
]

export const CAUSE_PHOTOS: Record<Cause, CausePhoto> = Object.fromEntries(
  Object.entries(BY_CAUSE).map(([k, v]) => [k, v[0]]),
) as Record<Cause, CausePhoto>

/**
 * One relevant photo per card for a rendered list: title matches first, then the cause's photos; a photo already
 * used in the list is skipped while another relevant one remains, so cards rarely repeat. Deterministic.
 */
export function pickCardPhotos(cards: { id: string; cause: Cause; title: string }[]): Map<string, CausePhoto> {
  const used = new Set<string>()
  const out = new Map<string, CausePhoto>()
  const withOptions = cards.map((c) => ({ id: c.id, options: [...new Set([...BY_TITLE.filter(([re]) => re.test(c.title)).map(([, p]) => p), ...BY_CAUSE[c.cause]])] }))
  // Cards with the fewest fitting photos choose first, so flexible cards fall back to their other relevant photos.
  for (const c of [...withOptions].sort((a, b) => a.options.length - b.options.length)) {
    const pick = c.options.find((p) => !used.has(p.src)) ?? c.options[0]
    used.add(pick.src)
    out.set(c.id, pick)
  }
  return out
}
