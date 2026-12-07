/**
 * PREVIEW-ONLY demo content for the home page.
 *
 * Active only when the build is connected to the isolated staging Supabase project (Vercel Preview).
 * Call sites test the build-time constant `__WK_PREVIEW_DEMO__` (vite.config.ts); in a production build it is the
 * literal `false`, so the bundler drops every use of this data. Nothing here is ever written to a database.
 *
 * Every organization name ends in "(Demo)", so cards show the amber "Demo" badge — never "Approved".
 * Titles and descriptions are fictional; no real person, organization or event is named.
 */
import type { OpportunityCard } from './platform'
import type { PublicEvent } from './events'
import type { ShiftSeats } from './seats'
import { SAMPLE_STORIES } from './stories.sample'
import type { Story } from './stories'

export const PREVIEW_DEMO: boolean = __WK_PREVIEW_DEMO__

type Seed = { id: string; title: string; org: string; cause: OpportunityCard['cause']; mode: OpportunityCard['mode']; city: string | null; country: string | null; inDays: number; hours: number; capacity: number; confirmed: number }

const SEEDS: Seed[] = [
  { id: 'demo-opp-1', title: 'Weekend food parcel packing (Demo)', org: 'Riverside Food Network (Demo)', cause: 'food_security', mode: 'onsite', city: 'Dhaka', country: 'BD', inDays: 3, hours: 4, capacity: 12, confirmed: 7 },
  { id: 'demo-opp-2', title: 'Mangrove planting day (Demo)', org: 'Green Delta Collective (Demo)', cause: 'climate', mode: 'onsite', city: 'Khulna', country: 'BD', inDays: 6, hours: 5, capacity: 20, confirmed: 11 },
  { id: 'demo-opp-3', title: 'After-school reading buddies (Demo)', org: 'Open Pages Learning (Demo)', cause: 'education', mode: 'onsite', city: 'Chattogram', country: 'BD', inDays: 4, hours: 2, capacity: 8, confirmed: 8 },
  { id: 'demo-opp-4', title: 'Remote interpreter support (Demo)', org: 'Bridge Languages (Demo)', cause: 'refugee_support', mode: 'remote', city: null, country: null, inDays: 2, hours: 2, capacity: 6, confirmed: 2 },
  { id: 'demo-opp-5', title: 'River-bank clean-up crew (Demo)', org: 'Clear Waters Circle (Demo)', cause: 'environment', mode: 'onsite', city: 'Sylhet', country: 'BD', inDays: 9, hours: 3, capacity: 25, confirmed: 9 },
  { id: 'demo-opp-6', title: 'Community garden build (Demo)', org: 'Common Ground Neighbours (Demo)', cause: 'community_development', mode: 'onsite', city: 'Rajshahi', country: 'BD', inDays: 12, hours: 4, capacity: 15, confirmed: 4 },
]

const at = (now: number, days: number, hour: number) => {
  const d = new Date(now); d.setUTCHours(hour, 0, 0, 0); d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString()
}

export function demoOpportunities(now = Date.now()): OpportunityCard[] {
  return SEEDS.map((s) => ({
    id: s.id, org_id: `${s.id}-org`, org_name: s.org, org_slug: '', title: s.title, cause: s.cause, mode: s.mode,
    country_code: s.country, city: s.city, is_sensitive: false, published_at: null, compensation_type: 'voluntary',
    compensation_details: null, selection_mode: 'open', application_deadline: null, skills_wanted: [],
    next_shift_at: at(now, s.inDays, 3), upcoming_shifts: 1, open_spots: Math.max(s.capacity - s.confirmed, 0), total_count: SEEDS.length,
  }))
}

export function demoAvailability(id: string, now = Date.now()): ShiftSeats[] {
  const s = SEEDS.find((x) => x.id === id)
  if (!s) return []
  return [{ shift_id: `${s.id}-shift`, title: null, starts_at: at(now, s.inDays, 3), ends_at: at(now, s.inDays, 3 + s.hours), status: 'scheduled',
    capacity: s.capacity, confirmed: s.confirmed, waitlisted: 0, waitlist_limit: 5 }]
}

export function demoEvents(now = Date.now()): PublicEvent[] {
  return SEEDS.filter((s) => s.mode !== 'remote').slice(0, 4).map((s) => ({
    id: `${s.id}-event`, title: s.title.replace(' (Demo)', ' — morning shift (Demo)'), starts_at: at(now, s.inDays, 3), ends_at: at(now, s.inDays, 3 + s.hours),
    capacity: s.capacity, opportunity_id: s.id,
    opportunities: {
      id: s.id, title: s.title, description: 'Fictional demo listing shown only in Preview builds.', cause: s.cause, mode: s.mode,
      city: s.city, country_code: s.country, compensation_type: 'voluntary', selection_mode: 'open', org_id: `${s.id}-org`,
      application_deadline: null,
      organizations: { id: `${s.id}-org`, name: s.org, slug: '', status: 'pending', logo_url: null },
    },
  }))
}

export const demoStories = (): Story[] => SAMPLE_STORIES

export const isDemoId = (id: string) => id.startsWith('demo-')
