import { isDemoOrg } from './orgTrust'
import type { MapPoint } from './mapKinds'
import { countryName, locate } from './geo'
import type { PublicEvent } from './events'
import { COMPENSATION_LABELS, type OpportunityCard, type OrgCard } from './platform'

const areaLabel = (city: string | null | undefined, cc: string | null | undefined) =>
  [city, cc ? countryName(cc) : null].filter(Boolean).join(', ') || 'Location not given'

/** Strips the " (Demo)" suffix; the Demo badge says it instead. */
export const plainName = (name: string | null | undefined) => (name ?? '').replace(/\s*\(Demo\)\s*$/i, '')

export type Built = { points: MapPoint[]; unplaced: number; remote: number }

/**
 * Turns public listings into map points. Only public, RLS-filtered data is used (published opportunities,
 * scheduled events of public opportunities, approved organizations). Remote listings are counted in `remote`
 * and never placed. Listings without a known city or country are counted in `unplaced` and stay off the map.
 * Points sit at a city (or country) centre — never a street address.
 */
export function buildMapPoints(opps: OpportunityCard[], events: PublicEvent[], orgs: OrgCard[]): Built {
  const points: MapPoint[] = []
  let unplaced = 0, remote = 0
  for (const o of opps) {
    if (o.mode === 'remote') { remote++; continue }
    const at = locate(o.city, o.country_code)
    if (!at) { unplaced++; continue }
    points.push({
      id: `opp:${o.id}`, kind: 'opp', ...at, title: plainName(o.title), sub: plainName(o.org_name), area: areaLabel(o.city, o.country_code),
      href: `/opportunities/${o.id}`, cause: o.cause, city: o.city, country: o.country_code, demo: isDemoOrg(o.org_name),
      detail: { kind: 'opp', mode: o.mode, openSpots: o.open_spots, upcomingShifts: o.upcoming_shifts, compensation: COMPENSATION_LABELS[o.compensation_type], nextShiftAt: o.next_shift_at },
    })
  }
  for (const e of events) {
    const o = e.opportunities
    if (!o) continue
    if (o.mode === 'remote') { remote++; continue }
    const at = locate(o.city, o.country_code)
    if (!at) { unplaced++; continue }
    points.push({
      id: `event:${e.id}`, kind: 'event', ...at, title: plainName(e.title || o.title), sub: plainName(o.organizations?.name), area: areaLabel(o.city, o.country_code),
      href: `/events/${e.id}`, cause: o.cause, city: o.city, country: o.country_code, demo: isDemoOrg(o.organizations?.name),
      detail: { kind: 'event', startsAt: e.starts_at, endsAt: e.ends_at, mode: o.mode, capacity: e.capacity },
    })
  }
  for (const g of orgs) {
    const at = locate(g.city, g.country_code)
    if (!at) { unplaced++; continue }
    points.push({
      id: `org:${g.id}`, kind: 'org', ...at, title: plainName(g.name), sub: g.published_opportunities === 0 ? 'No open opportunities' : `${g.published_opportunities} open opportunit${g.published_opportunities === 1 ? 'y' : 'ies'}`, area: areaLabel(g.city, g.country_code),
      href: `/organizations/${g.slug}`, cause: g.cause, city: g.city, country: g.country_code, demo: isDemoOrg(g.name),
      detail: { kind: 'org', orgType: g.org_type ?? null, openCount: g.published_opportunities, description: g.description, logoUrl: g.logo_url },
    })
  }
  return { points, unplaced, remote }
}
