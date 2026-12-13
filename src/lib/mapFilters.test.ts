import { describe, expect, it } from 'vitest'
import { EMPTY_MAP_FILTERS, cityCounts, matchesPoint, readMapFilters, writeMapFilters } from './mapFilters'
import { findPlace, distanceKm } from './geo'
import type { MapPoint } from './mapKinds'

const pt = (over: Partial<MapPoint>): MapPoint => ({
  id: 'x', kind: 'opp', lat: 23.81, lng: 90.41, precision: 'city', title: 'Food parcels', sub: 'Dhaka Food Relief', area: 'Dhaka, Bangladesh',
  href: '/', cause: 'food_security', city: 'Dhaka', country: 'BD', demo: false,
  detail: { kind: 'opp', mode: 'onsite', openSpots: 3, upcomingShifts: 1, compensation: 'Voluntary', nextShiftAt: null }, ...over,
})

describe('map filters', () => {
  it('reads only valid values from the URL and writes them back', () => {
    const f = readMapFilters(new URLSearchParams('kind=event&cause=health&country=bd&city=Dhaka&date=week&type=bogus&mode=remote&near=25'))
    expect(f).toEqual({ ...EMPTY_MAP_FILTERS, layer: 'event', cause: 'health', country: 'BD', city: 'Dhaka', date: 'week', near: '25' })
    expect(writeMapFilters(f).toString()).toBe('kind=event&cause=health&country=BD&city=Dhaka&date=week&near=25')
    expect(readMapFilters(new URLSearchParams('kind=people&country=ZZ')).layer).toBe('all')
  })
  it('matches kind, place, text, date and distance', () => {
    const now = Date.parse('2026-12-13T00:00:00Z')
    const ev = pt({ kind: 'event', detail: { kind: 'event', startsAt: '2026-12-15T09:00:00Z', endsAt: '2026-12-15T12:00:00Z', mode: 'onsite', capacity: 20 } })
    const f = EMPTY_MAP_FILTERS
    expect(matchesPoint(pt({}), { ...f, layer: 'event' }, now, null)).toBe(false)
    expect(matchesPoint(pt({}), { ...f, q: 'dhaka' }, now, null)).toBe(true)
    expect(matchesPoint(pt({ city: 'Chittagong' }), { ...f, city: 'Chattogram' }, now, null)).toBe(true)
    expect(matchesPoint(pt({}), { ...f, date: 'week' }, now, null)).toBe(false)
    expect(matchesPoint(ev, { ...f, date: 'week' }, now, null)).toBe(true)
    expect(matchesPoint(pt({}), { ...f, near: '10' }, now, null)).toBe(false)
    expect(matchesPoint(pt({}), { ...f, near: '10' }, now, { lat: 23.8, lng: 90.4 })).toBe(true)
    expect(matchesPoint(pt({ lat: 22.85, lng: 89.54 }), { ...f, near: '50' }, now, { lat: 23.8, lng: 90.4 })).toBe(false)
  })
  it('counts places per city and finds places locally', () => {
    expect(cityCounts([pt({}), pt({ id: 'y' }), pt({ id: 'z', city: 'Khulna' }), pt({ id: 'c', precision: 'country' })])).toEqual([{ city: 'Dhaka', count: 2 }, { city: 'Khulna', count: 1 }])
    expect(findPlace('chittagong')).toMatchObject({ city: 'Chattogram', country: 'BD', zoom: 11 })
    expect(findPlace('Bangladesh')).toMatchObject({ city: null, country: 'BD' })
    expect(findPlace('nowhere-ville')).toBeNull()
    expect(Math.round(distanceKm({ lat: 23.8103, lng: 90.4125 }, { lat: 22.8456, lng: 89.5403 }))).toBe(139)
  })
})
