import { Link } from 'react-router'
import type { CausePhoto } from '../../lib/causeImages'
import { eventTitle, type PublicEvent } from '../../lib/events'
import { eventDay, eventPhase, eventPlace, eventWhen, type EventPhase } from '../../lib/eventFilters'
import { CAUSE_LABELS, MODE_LABELS, startsIn } from '../../lib/format'
import { CompensationBadge } from '../cards'
import { CoverImage } from '../CoverImage'
import { Icon } from '../Icon'
import { OrgTrustBadge } from '../OrgTrustBadge'

/**
 * Event card system: four compositions with one anatomy (photo, status, cause, title, organization, schedule,
 * place, mode, pay). Photos are licensed, self-hosted cause illustrations (lib/causeImages), never a picture of
 * the event itself; everything else is the event's real data.
 */


const PHASE: Record<EventPhase, { label: string; cls: string }> = {
  live: { label: 'Happening now', cls: 'bg-emerald-700 text-white' },
  upcoming: { label: 'Upcoming', cls: 'bg-brand-700 text-white' },
  completed: { label: 'Completed', cls: 'bg-white/95 text-ink-700 ring-1 ring-neutral-100' },
}

export function EventStatusBadge({ phase, className = '' }: { phase: EventPhase; className?: string }) {
  const p = PHASE[phase]
  return (
    <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${p.cls} ${className}`}>
      {phase === 'completed' && <Icon name="check" size={12} />}
      {phase === 'live' && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-white" />}
      {p.label}
    </span>
  )
}

function OrgLine({ e, size = 'sm' }: { e: PublicEvent; size?: 'sm' | 'xs' }) {
  const org = e.opportunities?.organizations
  if (!org) return null
  return (
    <span className={`flex min-w-0 items-center gap-2 ${size === 'xs' ? 'text-xs' : 'text-sm'} text-ink-500`}>
      <span aria-hidden className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand-50 text-[10px] font-bold text-brand-800">{org.name.trim().charAt(0).toUpperCase()}</span>
      <span className="truncate">{org.name}</span>
    </span>
  )
}

const cause = (e: PublicEvent) => <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-brand-700">{CAUSE_LABELS[e.opportunities!.cause]}</span>
/** Whole-card link: the title's ::after covers the card; nothing else inside is interactive. */
const titleLink = (e: PublicEvent, cls: string) => (
  <Link to={`/events/${e.id}`} className={`after:absolute after:inset-0 after:content-[''] focus-visible:outline-none group-focus-within:underline ${cls}`}>{eventTitle(e)}</Link>
)
const shell = 'group relative overflow-hidden rounded-xl border border-neutral-100 bg-white shadow-[0_1px_2px_rgba(20,26,34,0.04)] transition-[border-color,box-shadow] hover:border-brand-600/40 hover:shadow-[0_8px_24px_rgba(20,26,34,0.08)]'

/** A · Featured: the next upcoming event, one per page. */
export function FeaturedEventCard({ e, now, photo }: { e: PublicEvent; now: number; photo?: CausePhoto }) {
  const o = e.opportunities!
  const phase = eventPhase(e, now)
  return (
    <article className={`${shell} grid md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]`}>
      <div className="relative">
        <CoverImage url={o.banner_url} cause={o.cause} fallback={photo} className="aspect-[3/2] h-auto md:aspect-auto md:h-full md:min-h-80" />
        {phase === 'upcoming' && <span className="absolute left-4 top-4 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-forest-900 shadow-sm">{startsIn(e.starts_at, now)}</span>}
      </div>
      <div className="flex flex-col p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          <EventStatusBadge phase={phase} />
          {o.organizations && <OrgTrustBadge name={o.organizations.name} status={o.organizations.status} />}
          <CompensationBadge type={o.compensation_type} />
        </div>
        <p className="mt-5">{cause(e)}</p>
        <h3 className="mt-1.5 font-display text-2xl font-bold leading-tight text-forest-900 sm:text-[1.75rem]">{titleLink(e, '')}</h3>
        <div className="mt-3"><OrgLine e={e} /></div>
        <ul className="mt-5 flex flex-col gap-2 text-[15px] text-ink-900">
          <li className="flex items-start gap-2.5"><Icon name="calendar" size={18} className="mt-0.5 shrink-0 text-brand-700" /><span className="font-semibold">{eventWhen(e)}</span></li>
          <li className="flex items-start gap-2.5"><Icon name="map-pin" size={18} className="mt-0.5 shrink-0 text-brand-700" /><span>{eventPlace(e)}{o.mode !== 'remote' && ` · ${MODE_LABELS[o.mode]}`}</span></li>
        </ul>
        {o.description && <p className="mt-4 line-clamp-2 text-[15px] leading-relaxed text-ink-500">{o.description}</p>}
        <span aria-hidden className="mt-6 inline-flex min-h-11 items-center gap-2 self-start rounded-lg bg-brand-700 px-5 text-[15px] font-semibold text-white transition-colors group-hover:bg-brand-800 md:mt-auto md:self-end">
          View details<Icon name="chevron-right" size={18} />
        </span>
      </div>
    </article>
  )
}

/** C · Grid card: the default, image-led browsing card. */
export function EventGridCard({ e, now, photo }: { e: PublicEvent; now: number; photo?: CausePhoto }) {
  const o = e.opportunities!
  const phase = eventPhase(e, now)
  return (
    <article className={`${shell} flex h-full flex-col`}>
      <div className="relative">
        <CoverImage url={o.banner_url} cause={o.cause} fallback={photo} className="aspect-[3/2] h-auto" />
        <EventStatusBadge phase={phase} className="absolute left-3 top-3" />
      </div>
      <div className="flex flex-1 flex-col p-4 sm:p-5">
        {cause(e)}
        <h3 className="mt-1 line-clamp-2 text-[17px] font-bold leading-snug text-ink-900">{titleLink(e, '')}</h3>
        <div className="mt-2"><OrgLine e={e} /></div>
        <div className="mt-auto pt-4">
          <div className="border-t border-neutral-100 pt-3 text-sm">
            <p className="font-semibold text-ink-900">{eventWhen(e)}</p>
            <p className="mt-0.5 text-ink-500">{eventPlace(e)}{o.mode !== 'remote' && ` · ${MODE_LABELS[o.mode]}`}</p>
          </div>
        </div>
      </div>
    </article>
  )
}

/** B · Horizontal list: dense results and narrow screens. */
export function EventListCard({ e, now, photo }: { e: PublicEvent; now: number; photo?: CausePhoto }) {
  const o = e.opportunities!
  const phase = eventPhase(e, now)
  return (
    <article className={`${shell} flex`}>
      <div className="relative w-28 shrink-0 sm:w-36">
        <CoverImage url={o.banner_url} cause={o.cause} fallback={photo} className="h-full min-h-28" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center gap-2">{cause(e)}{phase !== 'upcoming' && <EventStatusBadge phase={phase} />}</div>
        <h3 className="mt-1 line-clamp-2 text-[15px] font-bold leading-snug text-ink-900">{titleLink(e, '')}</h3>
        <div className="mt-1"><OrgLine e={e} size="xs" /></div>
        <p className="mt-auto pt-2 text-xs font-semibold text-ink-900">{eventDay(e.starts_at)} · <span className="font-normal text-ink-500">{eventPlace(e)}</span></p>
      </div>
    </article>
  )
}

/** D · Archive tile: compact, for recently held events. */
export function EventArchiveTile({ e, now, photo }: { e: PublicEvent; now: number; photo?: CausePhoto }) {
  const o = e.opportunities!
  return (
    <article className={`${shell} flex h-full flex-col`}>
      <div className="relative">
        <CoverImage url={o.banner_url} cause={o.cause} fallback={photo} className="aspect-[3/2] h-auto" />
        <EventStatusBadge phase={eventPhase(e, now)} className="absolute left-2.5 top-2.5" />
      </div>
      <div className="flex flex-1 flex-col p-3.5">
        {cause(e)}
        <h3 className="mt-1 line-clamp-2 text-[15px] font-bold leading-snug text-ink-900">{titleLink(e, '')}</h3>
        <div className="mt-1.5"><OrgLine e={e} size="xs" /></div>
        <p className="mt-auto pt-3 text-xs text-ink-500"><span className="font-semibold text-ink-900">{eventDay(e.starts_at)}</span> · {eventPlace(e)}</p>
      </div>
    </article>
  )
}

export function EventCardSkeletons({ count = 4 }: { count?: number }) {
  return (
    <ul aria-hidden className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="overflow-hidden rounded-xl border border-neutral-100 bg-white">
          <div className="aspect-[3/2] animate-pulse bg-neutral-100" />
          <div className="flex flex-col gap-2 p-5"><div className="h-3 w-20 animate-pulse rounded bg-neutral-100" /><div className="h-5 w-4/5 animate-pulse rounded bg-neutral-100" /><div className="h-4 w-2/3 animate-pulse rounded bg-neutral-100" /></div>
        </li>
      ))}
    </ul>
  )
}
