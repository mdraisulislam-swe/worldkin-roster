import { Constants, type Enums } from './database.types'
import { CAUSE_LABELS } from './format'
import { ORG_TYPES, ORG_TYPE_LABELS, type OrgType } from './platform'

/**
 * /organizations filter model. One URL state drives the search bar, mobile sheet, chips, count and messages.
 * Everything maps onto the list_organizations RPC (approved organizations only; counts are real).
 */
export type OrgFilters = { q: string; cause: Enums<'cause_category'> | ''; type: OrgType | ''; country: string }
export const EMPTY_ORG_FILTERS: OrgFilters = { q: '', cause: '', type: '', country: '' }
export const ORG_PAGE_SIZE = 12

const oneOf = <T extends string>(list: readonly T[], v: string | null): T | '' => (v && (list as readonly string[]).includes(v) ? (v as T) : '')

export function readOrgFilters(p: URLSearchParams): OrgFilters {
  const country = (p.get('country') ?? '').trim().toUpperCase()
  return {
    q: (p.get('q') ?? '').trim().slice(0, 100),
    cause: oneOf(Constants.public.Enums.cause_category, p.get('cause')),
    type: oneOf(ORG_TYPES, p.get('type')),
    country: /^[A-Z]{2}$/.test(country) ? country : '',
  }
}
export const readOrgPage = (p: URLSearchParams) => Math.max(1, Math.min(1000, Number.parseInt(p.get('page') ?? '1', 10) || 1))

/** Filters to URL; any filter change returns to page 1. */
export function writeOrgFilters(f: OrgFilters, page = 1): URLSearchParams {
  const n = new URLSearchParams()
  for (const k of ['q', 'cause', 'type', 'country'] as const) if (f[k]) n.set(k, f[k])
  if (page > 1) n.set('page', String(page))
  return n
}
export const countOrgFilters = (f: OrgFilters) => (['cause', 'type', 'country'] as const).filter((k) => f[k]).length

export function orgChips(f: OrgFilters, countryLabel: (code: string) => string): { key: keyof OrgFilters; label: string }[] {
  const out: { key: keyof OrgFilters; label: string }[] = []
  if (f.q) out.push({ key: 'q', label: `“${f.q}”` })
  if (f.cause) out.push({ key: 'cause', label: CAUSE_LABELS[f.cause] })
  if (f.type) out.push({ key: 'type', label: ORG_TYPE_LABELS[f.type] })
  if (f.country) out.push({ key: 'country', label: countryLabel(f.country) })
  return out
}

/** "None open" / "1 open" / "3 open": the RPC's published-opportunity count, never estimated. */
export const openLabel = (n: number) => (n > 0 ? `${n} open` : 'None open')
export const openLong = (n: number) => (n > 0 ? `${n} open opportunit${n === 1 ? 'y' : 'ies'}` : 'No open opportunities right now')
