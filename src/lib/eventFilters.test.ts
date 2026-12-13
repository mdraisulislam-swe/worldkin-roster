import { describe, expect, it } from 'vitest'
import type { PublicEvent } from './events'
import { countEventFilters, eventChips, eventPhase, eventPlace, matchesEvent, placeOptions, readEventFilters, writeEventFilters } from './eventFilters'

const ev = (o: Partial<NonNullable<PublicEvent['opportunities']>>, e: Partial<PublicEvent> = {}): PublicEvent => ({
  id: 'e1', title: 'Morning shift', starts_at: '2026-12-20T03:00:00Z', ends_at: '2026-12-20T05:00:00Z', capacity: 10, opportunity_id: 'o1',
  opportunities: { id: 'o1', title: 'Winter Clothing Drive', description: '', cause: 'humanitarian', mode: 'onsite', city: 'Dhaka', country_code: 'BD',
    compensation_type: 'voluntary', selection_mode: 'open', org_id: 'g1', organizations: { id: 'g1', name: 'Dhaka Community Initiative', slug: 'dci', status: 'verified', logo_url: null }, ...o },
  ...e,
})

describe('event filters', () => {
  it('reads only valid values and keeps the old compensation parameter', () => {
    const f = readEventFilters(new URLSearchParams('cause=nope&mode=remote&compensation=paid&status=done&place=Dhaka'))
    expect(f).toMatchObject({ cause: '', mode: 'remote', comp: 'paid', status: '', place: 'Dhaka' })
    expect(countEventFilters(f)).toBe(3)
    expect(readEventFilters(writeEventFilters(f))).toEqual(f)
  })
  it('matches search across event title, opportunity and organization', () => {
    const e = ev({})
    expect(matchesEvent(e, readEventFilters(new URLSearchParams('q=community initiative')))).toBe(true)
    expect(matchesEvent(e, readEventFilters(new URLSearchParams('q=winter morning')))).toBe(true)
    expect(matchesEvent(e, readEventFilters(new URLSearchParams('q=flood')))).toBe(false)
    expect(matchesEvent(e, readEventFilters(new URLSearchParams('cause=health')))).toBe(false)
    expect(matchesEvent(e, readEventFilters(new URLSearchParams('place=dhaka')))).toBe(true)
  })
  it('never repeats Remote and builds location options from real events', () => {
    const remote = ev({ mode: 'remote', city: null, country_code: null }, { id: 'e2' })
    expect(eventPlace(remote)).toBe('Remote')
    expect(placeOptions([ev({}), remote, ev({}, { id: 'e3' })])).toEqual([{ value: 'Dhaka', label: 'Dhaka, BD' }, { value: 'remote', label: 'Remote' }])
  })
  it('derives phase from time and labels chips', () => {
    const e = ev({})
    expect(eventPhase(e, Date.parse('2026-12-19T00:00:00Z'))).toBe('upcoming')
    expect(eventPhase(e, Date.parse('2026-12-20T04:00:00Z'))).toBe('live')
    expect(eventPhase(e, Date.parse('2026-12-21T00:00:00Z'))).toBe('completed')
    expect(eventChips(readEventFilters(new URLSearchParams('status=completed&mode=hybrid')), (v) => v).map((c) => c.label)).toEqual(['Hybrid', 'Completed'])
  })
})
