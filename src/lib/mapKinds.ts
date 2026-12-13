import type { Enums } from './database.types'
import type { OrgType } from './platform'

export type MapPointKind = 'opp' | 'event' | 'org'

/** Fields shown in the place preview; every value comes from a public listing. */
export type MapPointDetail =
  | { kind: 'opp'; mode: Enums<'opportunity_mode'>; openSpots: number; upcomingShifts: number; compensation: string; nextShiftAt: string | null }
  | { kind: 'event'; startsAt: string; endsAt: string; mode: Enums<'opportunity_mode'>; capacity: number }
  | { kind: 'org'; orgType: OrgType | null; openCount: number; description: string | null; logoUrl: string | null }

export type MapPoint = {
  id: string; kind: MapPointKind; lat: number; lng: number; precision: 'city' | 'country'
  title: string; sub: string; area: string; href: string
  cause: Enums<'cause_category'> | null; city: string | null; country: string | null; demo: boolean
  detail: MapPointDetail
}

/** Kind → label, colour and marker shape. Shape and colour together, so a marker never depends on colour alone. */
export const KIND_STYLE: Record<MapPointKind, { label: string; plural: string; color: string; shape: 'circle' | 'diamond' | 'square' }> = {
  opp: { label: 'Opportunity', plural: 'Opportunities', color: '#0B5148', shape: 'circle' },
  event: { label: 'Event', plural: 'Events', color: '#B8650A', shape: 'diamond' },
  org: { label: 'Organization', plural: 'Organizations', color: '#172B27', shape: 'square' },
}
