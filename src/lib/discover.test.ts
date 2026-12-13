import { describe, expect, it } from 'vitest'
import { activeChips, countActive, placeLine, readFilters, readPage, readSort, toSearch, writeFilters } from './discover'

describe('discover filters', () => {
  it('ignores invalid URL values instead of crashing or querying with them', () => {
    const f = readFilters(new URLSearchParams('cause=nope&mode=moon&comp=x&from=not-a-date&country=bd&open=1'))
    expect(f).toMatchObject({ cause: '', mode: '', comp: '', from: '', country: 'BD', open: true })
    expect(readPage(new URLSearchParams('page=-3'))).toBe(1)
    expect(countActive(f)).toBe(2)
  })
  it('round-trips through the URL and resets the page', () => {
    const f = readFilters(new URLSearchParams('q=food&cause=health&mode=remote&from=2026-12-20&page=4'))
    const n = writeFilters(f, 'newest')
    expect(n.get('page')).toBeNull()
    expect(readFilters(n)).toEqual(f)
    expect(toSearch(f, 'newest', 2).startsAfter).toMatch(/^2026-12-/)
  })
  it('only sorts by relevance when there is a search text', () => {
    expect(readSort(new URLSearchParams('sort=relevance'), false)).toBe('soonest')
    expect(readSort(new URLSearchParams(''), true)).toBe('relevance')
    expect(readSort(new URLSearchParams('sort=closing'), true)).toBe('closing')
  })
  it('never repeats the work arrangement in the place line', () => {
    expect(placeLine({ city: null, country_code: null, mode: 'remote' })).toBe('Remote')
    expect(placeLine({ city: 'Dhaka', country_code: 'BD', mode: 'onsite' })).toBe('Dhaka, BD · On-site')
  })
  it('labels active filters as removable chips', () => {
    const chips = activeChips(readFilters(new URLSearchParams('mode=hybrid&open=1')), (c) => c)
    expect(chips.map((c) => c.key)).toEqual(['mode', 'open'])
  })
})
