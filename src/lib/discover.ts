import { Constants, type Enums } from './database.types'
import { CAUSE_LABELS, MODE_LABELS } from './format'
import { COMPENSATION_LABELS, COMPENSATION_TYPES, type CompensationType, type OpportunitySearch, type SearchSort } from './platform'

/**
 * Discover (/explore) filter model. Every value lives in the URL so a result set is shareable and the back button works.
 * Each field maps 1:1 to a `search_opportunities` argument; nothing here is filtered client-side.
 */
export type DiscoverFilters = {
  q: string
  cause: Enums<'cause_category'> | ''
  mode: Enums<'opportunity_mode'> | ''
  comp: CompensationType | ''
  country: string
  city: string
  skill: string
  from: string
  open: boolean
}

export const EMPTY_FILTERS: DiscoverFilters = { q: '', cause: '', mode: '', comp: '', country: '', city: '', skill: '', from: '', open: false }

export const SORTS: { value: SearchSort; label: string }[] = [
  { value: 'soonest', label: 'Soonest shift' },
  { value: 'closing', label: 'Closing soon' },
  { value: 'newest', label: 'Newest' },
  { value: 'most_open', label: 'Most seats left' },
  { value: 'relevance', label: 'Best match' },
]

const CAUSES = Constants.public.Enums.cause_category
const MODES = Constants.public.Enums.opportunity_mode
const oneOf = <T extends string>(list: readonly T[], v: string | null): T | '' => (v && (list as readonly string[]).includes(v) ? (v as T) : '')
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v))

export function readFilters(p: URLSearchParams): DiscoverFilters {
  const from = (p.get('from') ?? '').trim()
  return {
    q: (p.get('q') ?? '').trim(),
    cause: oneOf(CAUSES, p.get('cause')),
    mode: oneOf(MODES, p.get('mode')),
    comp: oneOf(COMPENSATION_TYPES, p.get('comp')),
    country: (p.get('country') ?? '').trim().toUpperCase(),
    city: (p.get('city') ?? '').trim(),
    skill: (p.get('skill') ?? '').trim(),
    from: isDate(from) ? from : '',
    open: p.get('open') === '1',
  }
}

export function readSort(p: URLSearchParams, hasQuery: boolean): SearchSort {
  const s = SORTS.find((x) => x.value === p.get('sort'))?.value
  if (s === 'relevance' && !hasQuery) return 'soonest'
  return s ?? (hasQuery ? 'relevance' : 'soonest')
}

export function readPage(p: URLSearchParams): number {
  return Math.max(1, Math.floor(Number(p.get('page') ?? 1)) || 1)
}

/** New URL params for these filters. The sort is kept; the page always resets. */
export function writeFilters(f: DiscoverFilters, sort?: string | null): URLSearchParams {
  const n = new URLSearchParams()
  for (const k of ['q', 'cause', 'mode', 'comp', 'country', 'city', 'skill', 'from'] as const) {
    const v = f[k].trim()
    if (v) n.set(k, k === 'country' ? v.toUpperCase() : v)
  }
  if (f.open) n.set('open', '1')
  if (sort) n.set('sort', sort)
  return n
}

export function toSearch(f: DiscoverFilters, sort: SearchSort, page: number, pageSize = 12): OpportunitySearch {
  return {
    query: f.q, cause: f.cause || undefined, mode: f.mode || undefined, compensation: f.comp || undefined,
    country: f.country, city: f.city, skill: f.skill, onlyOpen: f.open,
    startsAfter: f.from ? new Date(`${f.from}T00:00:00`).toISOString() : undefined,
    sort, page, pageSize,
  }
}

/** Filters other than the search text, as removable chips. The search text has its own field. */
export function activeChips(f: DiscoverFilters, countryName: (code: string) => string): { key: keyof DiscoverFilters; label: string }[] {
  const out: { key: keyof DiscoverFilters; label: string }[] = []
  if (f.cause) out.push({ key: 'cause', label: CAUSE_LABELS[f.cause] })
  if (f.mode) out.push({ key: 'mode', label: MODE_LABELS[f.mode] })
  if (f.comp) out.push({ key: 'comp', label: COMPENSATION_LABELS[f.comp] })
  if (f.country) out.push({ key: 'country', label: countryName(f.country) })
  if (f.city) out.push({ key: 'city', label: f.city })
  if (f.skill) out.push({ key: 'skill', label: `Skill: ${f.skill}` })
  if (f.from) out.push({ key: 'from', label: `From ${new Date(`${f.from}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` })
  if (f.open) out.push({ key: 'open', label: 'Open seats' })
  return out
}

/**
 * "Dhaka, BD · On-site" without repeating the mode: remote roles with no place read just "Remote",
 * and a place is only joined to the mode when it exists.
 */
export function placeLine(o: { city: string | null; country_code: string | null; mode: Enums<'opportunity_mode'> }): string {
  const place = [o.city, o.country_code].filter(Boolean).join(', ')
  return place ? `${place} · ${MODE_LABELS[o.mode]}` : MODE_LABELS[o.mode]
}

export const countActive = (f: DiscoverFilters) =>
  (['cause', 'mode', 'comp', 'country', 'city', 'skill', 'from'] as const).filter((k) => f[k]).length + (f.open ? 1 : 0)

/** Shared text/select control style for the Discover search bar and filters. */
export const fieldCls = 'min-h-11 w-full rounded-lg border border-line bg-white px-3 text-[15px] text-ink-900 outline-none placeholder:text-ink-500/80 focus:border-brand-600 focus:ring-3 focus:ring-brand-600/25'
