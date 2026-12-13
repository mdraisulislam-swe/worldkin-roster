import { Constants, type Enums } from './database.types'
import { CAUSE_LABELS, MODE_LABELS } from './format'
import { ORG_TYPES, ORG_TYPE_LABELS, type OrgType } from './platform'
import { countryName, distanceKm, findPlace, isCountryCode } from './geo'
import type { MapPoint, MapPointKind } from './mapKinds'

export type MapLayer = MapPointKind | 'all' | 'volunteers'
export type MapDate = '' | 'week' | 'month'
export type MapSort = 'relevance' | 'name' | 'nearest'
export type MapFilters = {
  layer: MapLayer; q: string; cause: Enums<'cause_category'> | ''; country: string; city: string
  date: MapDate; type: OrgType | ''; mode: Enums<'opportunity_mode'> | ''; near: '' | '10' | '25' | '50'
}
export const EMPTY_MAP_FILTERS: MapFilters = { layer: 'all', q: '', cause: '', country: '', city: '', date: '', type: '', mode: '', near: '' }

const LAYERS: MapLayer[] = ['all', 'opp', 'event', 'org', 'volunteers']
const oneOf = <T extends string>(list: readonly T[], v: string | null): T | '' => (v && (list as readonly string[]).includes(v) ? (v as T) : '')

/** Reads filters from the URL; anything unknown is dropped, so a hand-edited link cannot break the page. */
export function readMapFilters(p: URLSearchParams): MapFilters {
  const country = (p.get('country') ?? '').toUpperCase()
  return {
    layer: oneOf(LAYERS, p.get('kind')) || 'all',
    q: (p.get('q') ?? '').slice(0, 100),
    cause: oneOf(Constants.public.Enums.cause_category, p.get('cause')),
    country: /^[A-Z]{2}$/.test(country) && isCountryCode(country) ? country : '',
    city: (p.get('city') ?? '').trim().slice(0, 60),
    date: oneOf(['week', 'month'] as const, p.get('date')),
    type: oneOf(ORG_TYPES, p.get('type')),
    mode: oneOf(['onsite', 'hybrid'] as const, p.get('mode')),
    near: oneOf(['10', '25', '50'] as const, p.get('near')),
  }
}

export function writeMapFilters(f: MapFilters): URLSearchParams {
  const p = new URLSearchParams()
  if (f.layer !== 'all') p.set('kind', f.layer)
  for (const k of ['q', 'cause', 'country', 'city', 'date', 'type', 'mode', 'near'] as const) if (f[k]) p.set(k, f[k])
  return p
}

/** Filters that narrow the results (the layer and search text are shown elsewhere). */
export const countMapFilters = (f: MapFilters) => (['cause', 'country', 'city', 'date', 'type', 'mode', 'near'] as const).filter((k) => f[k]).length

/** Same city, also across spellings the gazetteer knows (Chittagong = Chattogram). */
const sameCity = (a: string | null, b: string) => {
  if ((a ?? '').trim().toLowerCase() === b.trim().toLowerCase()) return true
  const pa = a ? findPlace(a) : null, pb = findPlace(b)
  return !!pa?.city && pa.city === pb?.city
}

/**
 * Whether a point passes the filters. Filters that do not apply to a kind (event date for organizations,
 * organization type for events) leave other kinds out, so the count always matches what is listed.
 */
export function matchesPoint(p: MapPoint, f: MapFilters, now: number, origin: { lat: number; lng: number } | null): boolean {
  if (f.layer !== 'all' && f.layer !== p.kind) return false
  if (f.cause && p.cause !== f.cause) return false
  if (f.country && p.country?.toUpperCase() !== f.country) return false
  if (f.city && !sameCity(p.city, f.city)) return false
  if (f.date) {
    if (p.detail.kind !== 'event') return false
    const days = f.date === 'week' ? 7 : 31
    const t = Date.parse(p.detail.startsAt)
    if (!(t >= now - 864e5 && t <= now + days * 864e5)) return false
  }
  if (f.type && (p.detail.kind !== 'org' || p.detail.orgType !== f.type)) return false
  if (f.mode && (p.detail.kind === 'org' || p.detail.mode !== f.mode)) return false
  if (f.near) {
    if (!origin) return false
    if (distanceKm(origin, p) > Number(f.near)) return false
  }
  if (f.q) {
    const q = f.q.trim().toLowerCase()
    if (q && ![p.title, p.sub, p.area].some((s) => s.toLowerCase().includes(q))) return false
  }
  return true
}

export function sortPoints(points: MapPoint[], sort: MapSort, origin: { lat: number; lng: number } | null): MapPoint[] {
  if (sort === 'name') return [...points].sort((a, b) => a.title.localeCompare(b.title))
  if (sort === 'nearest' && origin) return [...points].sort((a, b) => distanceKm(origin, a) - distanceKm(origin, b))
  return points
}

/** Cities with at least one place, most places first (country-level points are not a city). */
export function cityCounts(points: MapPoint[]): { city: string; count: number }[] {
  const m = new Map<string, { city: string; count: number }>()
  for (const p of points) {
    if (p.precision !== 'city' || !p.city) continue
    const k = p.city.trim().toLowerCase()
    const e = m.get(k) ?? { city: p.city.trim(), count: 0 }
    e.count++
    m.set(k, e)
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.city.localeCompare(b.city))
}

export type MapChip = { key: keyof MapFilters; label: string }
export function mapChips(f: MapFilters): MapChip[] {
  const c: MapChip[] = []
  if (f.cause) c.push({ key: 'cause', label: CAUSE_LABELS[f.cause] })
  if (f.country) c.push({ key: 'country', label: countryName(f.country) })
  if (f.city) c.push({ key: 'city', label: f.city })
  if (f.date) c.push({ key: 'date', label: f.date === 'week' ? 'This week' : 'This month' })
  if (f.type) c.push({ key: 'type', label: ORG_TYPE_LABELS[f.type] })
  if (f.mode) c.push({ key: 'mode', label: MODE_LABELS[f.mode] })
  if (f.near) c.push({ key: 'near', label: `Within ${f.near} km` })
  return c
}

/** "7 places", "1 place". */
export const placesLabel = (n: number) => `${n} place${n === 1 ? '' : 's'}`

export type Bounds = { south: number; west: number; north: number; east: number }
/** Whether a point is inside the visible map area (handles the antimeridian and a fully zoomed-out world). */
export const inBounds = (b: Bounds | null, p: { lat: number; lng: number }) =>
  !b || (p.lat >= b.south && p.lat <= b.north && (b.east - b.west >= 360 || (b.west <= b.east ? p.lng >= b.west && p.lng <= b.east : p.lng >= b.west || p.lng <= b.east)))
