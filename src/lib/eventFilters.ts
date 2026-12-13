import { Constants, type Enums } from './database.types'
import { CAUSE_LABELS, MODE_LABELS } from './format'
import { COMPENSATION_LABELS, COMPENSATION_TYPES, type CompensationType } from './platform'
import { eventTitle, type PublicEvent } from './events'

/**
 * Events (/events) filter model: one URL-backed state drives the desktop filter bar, the active chips, the mobile
 * sheet, the result count and the result messages, so the page never says two things at once.
 * Events come from the existing public shift queries; filtering is applied to that loaded, RLS-filtered set.
 */
export type EventStatus = 'upcoming' | 'completed'
export type EventFilters = {
  q: string
  cause: Enums<'cause_category'> | ''
  mode: Enums<'opportunity_mode'> | ''
  comp: CompensationType | ''
  status: EventStatus | ''
  place: string
}
export const EMPTY_EVENT_FILTERS: EventFilters = { q: '', cause: '', mode: '', comp: '', status: '', place: '' }

const oneOf = <T extends string>(list: readonly T[], v: string | null): T | '' => (v && (list as readonly string[]).includes(v) ? (v as T) : '')

export function readEventFilters(p: URLSearchParams): EventFilters {
  return {
    q: (p.get('q') ?? '').trim(),
    cause: oneOf(Constants.public.Enums.cause_category, p.get('cause')),
    mode: oneOf(Constants.public.Enums.opportunity_mode, p.get('mode')),
    // `compensation` was the parameter name before this page used a shared model; still accepted.
    comp: oneOf(COMPENSATION_TYPES, p.get('comp') ?? p.get('compensation')),
    status: oneOf(['upcoming', 'completed'] as const, p.get('status')),
    place: (p.get('place') ?? '').trim(),
  }
}

export function writeEventFilters(f: EventFilters): URLSearchParams {
  const n = new URLSearchParams()
  for (const k of ['q', 'cause', 'mode', 'comp', 'status', 'place'] as const) if (f[k]) n.set(k, f[k])
  return n
}

export const countEventFilters = (f: EventFilters) => (['cause', 'mode', 'comp', 'status', 'place'] as const).filter((k) => f[k]).length

/** Where an event happens, as one honest line: "Remote" for remote roles, never "Remote · Remote". */
export function eventPlace(e: PublicEvent): string {
  const o = e.opportunities
  if (!o) return ''
  if (o.mode === 'remote') return 'Remote'
  return [o.city, o.country_code].filter(Boolean).join(', ') || MODE_LABELS[o.mode]
}

/** Location filter value: the city when there is one, else the country code; remote events use "remote". */
export function placeKey(e: PublicEvent): string {
  const o = e.opportunities
  if (!o) return ''
  if (o.mode === 'remote') return 'remote'
  return (o.city || o.country_code || '').trim()
}

export function placeOptions(events: PublicEvent[]): { value: string; label: string }[] {
  const seen = new Map<string, string>()
  for (const e of events) {
    const k = placeKey(e)
    if (k && !seen.has(k)) seen.set(k, k === 'remote' ? 'Remote' : eventPlace(e))
  }
  return [...seen].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label))
}

export function matchesEvent(e: PublicEvent, f: EventFilters): boolean {
  const o = e.opportunities
  if (!o) return false
  if (f.cause && o.cause !== f.cause) return false
  if (f.mode && o.mode !== f.mode) return false
  if (f.comp && o.compensation_type !== f.comp) return false
  if (f.place && placeKey(e).toLowerCase() !== f.place.toLowerCase()) return false
  if (f.q) {
    const hay = `${eventTitle(e)} ${o.title} ${o.organizations?.name ?? ''} ${o.city ?? ''}`.toLowerCase()
    if (!f.q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w))) return false
  }
  return true
}

export function eventChips(f: EventFilters, placeLabel: (v: string) => string): { key: keyof EventFilters; label: string }[] {
  const out: { key: keyof EventFilters; label: string }[] = []
  if (f.q) out.push({ key: 'q', label: `“${f.q}”` })
  if (f.cause) out.push({ key: 'cause', label: CAUSE_LABELS[f.cause] })
  if (f.place) out.push({ key: 'place', label: placeLabel(f.place) })
  if (f.mode) out.push({ key: 'mode', label: MODE_LABELS[f.mode] })
  if (f.comp) out.push({ key: 'comp', label: COMPENSATION_LABELS[f.comp] })
  if (f.status) out.push({ key: 'status', label: f.status === 'upcoming' ? 'Upcoming' : 'Completed' })
  return out
}

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
export const eventDay = (iso: string) => dayFmt.format(new Date(iso))
export const eventTime = (e: PublicEvent) => `${timeFmt.format(new Date(e.starts_at))} – ${timeFmt.format(new Date(e.ends_at))}`
export const eventWhen = (e: PublicEvent) => `${eventDay(e.starts_at)} · ${eventTime(e)}`

export type EventPhase = 'live' | 'upcoming' | 'completed'
export function eventPhase(e: PublicEvent, now: number): EventPhase {
  if (new Date(e.ends_at).getTime() <= now) return 'completed'
  return new Date(e.starts_at).getTime() <= now ? 'live' : 'upcoming'
}
