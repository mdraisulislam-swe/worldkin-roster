import type { MapPoint } from './mapKinds'

/** One public place on the homepage globe: a city, never a person or an exact address. */
export type GlobePlace = { key: string; lat: number; lng: number; area: string; opps: number; events: number; orgs: number }

/**
 * Groups the public map points (see `buildMapPoints`: published opportunities, scheduled public events and verified
 * organizations, city precision only) into one entry per city with real counts. Nothing is invented: no point, no place.
 * Largest first, so the globe can face the busiest place and the text list reads in a useful order.
 */
export function placesFromPoints(points: MapPoint[]): GlobePlace[] {
  const byCity = new Map<string, GlobePlace>()
  for (const p of points) {
    if (p.precision !== 'city' || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue
    const key = `${p.lat.toFixed(2)},${p.lng.toFixed(2)}`
    const place = byCity.get(key) ?? { key, lat: p.lat, lng: p.lng, area: p.area, opps: 0, events: 0, orgs: 0 }
    if (p.kind === 'opp') place.opps++
    else if (p.kind === 'event') place.events++
    else place.orgs++
    byCity.set(key, place)
  }
  const total = (g: GlobePlace) => g.opps + g.events + g.orgs
  return [...byCity.values()].sort((a, b) => total(b) - total(a) || a.area.localeCompare(b.area))
}

/** Plain-language summary of one place, for the text list that stands in for the canvas. */
export function describePlace(g: GlobePlace): string {
  const part = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : null)
  return [part(g.opps, 'opportunity', 'opportunities'), part(g.events, 'event', 'events'), part(g.orgs, 'organization', 'organizations')].filter(Boolean).join(' · ')
}
