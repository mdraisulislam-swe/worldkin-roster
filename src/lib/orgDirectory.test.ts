import { describe, expect, it } from 'vitest'
import { countOrgFilters, openLabel, openLong, orgChips, readOrgFilters, readOrgPage, writeOrgFilters } from './orgDirectory'

describe('organization directory filters', () => {
  it('accepts only valid values and round-trips through the URL', () => {
    const f = readOrgFilters(new URLSearchParams('q= food &cause=nope&type=ngo&country=bd'))
    expect(f).toEqual({ q: 'food', cause: '', type: 'ngo', country: 'BD' })
    expect(readOrgFilters(new URLSearchParams('country=Bangladesh')).country).toBe('')
    expect(readOrgFilters(writeOrgFilters(f))).toEqual(f)
    expect(countOrgFilters(f)).toBe(2)
  })
  it('resets to page 1 on filter change and clamps the page', () => {
    expect(writeOrgFilters({ q: '', cause: 'health', type: '', country: '' }).toString()).toBe('cause=health')
    expect(writeOrgFilters({ q: '', cause: '', type: '', country: '' }, 3).toString()).toBe('page=3')
    expect(readOrgPage(new URLSearchParams('page=-4'))).toBe(1)
    expect(readOrgPage(new URLSearchParams('page=abc'))).toBe(1)
  })
  it('labels chips and real counts honestly', () => {
    expect(orgChips({ q: 'x', cause: 'health', type: 'charity', country: 'BD' }, () => 'Bangladesh').map((c) => c.label)).toEqual(['“x”', 'Health', 'Charity', 'Bangladesh'])
    expect([openLabel(0), openLabel(2), openLong(1), openLong(0)]).toEqual(['None open', '2 open', '1 open opportunity', 'No open opportunities right now'])
  })
})
