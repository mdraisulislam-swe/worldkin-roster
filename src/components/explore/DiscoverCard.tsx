import { Link } from 'react-router'
import type { CausePhoto } from '../../lib/causeImages'
import { CAUSE_LABELS, formatDateTime, spotsLabel } from '../../lib/format'
import { placeLine } from '../../lib/discover'
import type { OpportunityCard } from '../../lib/platform'
import { CompensationBadge } from '../cards'
import { CoverImage } from '../CoverImage'
import { Icon } from '../Icon'
import { OrgTrustBadge } from '../OrgTrustBadge'

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

/**
 * Discover result card. The photo is a licensed, self-hosted illustration of the cause (see lib/causeImages),
 * never a picture of this organization; every other value comes from `search_opportunities`.
 * Hierarchy: cause → title → organization → when / where → pay and how to join → skills → deadline and action.
 */
export function DiscoverCard({ o, now, photo, linkState }: { o: OpportunityCard; now: number; photo?: CausePhoto; linkState?: unknown }) {
  const to = `/opportunities/${o.id}`
  const spots = o.selection_mode === 'open' ? spotsLabel(o.open_spots, o.upcoming_shifts) : null
  const deadline = o.application_deadline ? new Date(o.application_deadline).getTime() : null
  const closed = deadline !== null && deadline <= now
  const deadlineSoon = deadline !== null && !closed && deadline - now < 3 * 86_400_000
  const skills = o.skills_wanted.slice(0, 2)
  const status = o.application_deadline
    ? { text: closed ? 'Applications closed' : `Apply by ${shortDate(o.application_deadline)}`, tone: deadlineSoon ? 'warn' : closed ? 'muted' : 'normal' }
    : spots ? { text: spots.text, tone: spots.tone === 'warn' ? 'warn' : 'normal' }
    : { text: o.selection_mode === 'application' ? 'Rolling applications' : 'Seats not listed yet', tone: 'muted' }
  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-neutral-100 bg-white shadow-[0_1px_2px_rgba(20,26,34,0.04)] transition-[border-color,box-shadow] hover:border-brand-600/40 hover:shadow-[0_8px_24px_rgba(20,26,34,0.08)]">
      <CoverImage cause={o.cause} fallback={photo} className="aspect-[16/9] h-auto" />
      <div className="flex flex-1 flex-col px-5 pb-5 pt-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-brand-700">{CAUSE_LABELS[o.cause]}</p>
        <h3 className="mt-1.5 line-clamp-2 text-lg font-bold leading-snug text-ink-900">
          {/* The whole card is clickable through this link's ::after; inner links sit above it. */}
          <Link to={to} state={linkState} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none group-focus-within:underline">{o.title}</Link>
        </h3>
        <p className="mt-1.5 flex min-w-0 items-center gap-2 text-sm text-ink-500">
          <Link to={`/organizations/${o.org_slug}`} className="relative z-10 truncate hover:text-brand-700 hover:underline">{o.org_name}</Link>
          <span className="relative z-10 shrink-0"><OrgTrustBadge name={o.org_name} status="verified" compact /></span>
        </p>
        <ul className="mt-4 flex flex-col gap-1.5 text-sm text-ink-700">
          <li className="flex items-start gap-2"><Icon name="calendar" size={16} className="mt-0.5 shrink-0 text-brand-700" /><span>{o.next_shift_at ? formatDateTime(o.next_shift_at) : 'No shift scheduled yet'}</span></li>
          <li className="flex items-start gap-2"><Icon name="map-pin" size={16} className="mt-0.5 shrink-0 text-brand-700" /><span className="min-w-0 truncate">{placeLine(o)}</span></li>
        </ul>
        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          <CompensationBadge type={o.compensation_type} />
          <span className="inline-flex items-center gap-1 rounded-full border border-neutral-100 bg-white px-2.5 py-0.5 text-xs font-semibold text-ink-700">
            <Icon name={o.selection_mode === 'application' ? 'file-text' : 'check'} size={13} />{o.selection_mode === 'application' ? 'Apply' : 'Instant sign-up'}
          </span>
        </div>
        {skills.length > 0 && (
          <p className="mt-3 truncate text-xs text-ink-500">
            <span className="font-medium text-ink-700">Skills: </span>{skills.join(', ')}{o.skills_wanted.length > skills.length ? ` +${o.skills_wanted.length - skills.length}` : ''}
          </p>
        )}
        <div className="mt-auto pt-5">
          <div className="flex items-center justify-between gap-3 border-t border-neutral-100 pt-4">
            <p className={`min-w-0 truncate text-sm ${status.tone === 'warn' ? 'font-semibold text-amber-900' : status.tone === 'muted' ? 'text-ink-500' : 'font-medium text-ink-900'}`}>{status.text}</p>
            <span aria-hidden className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap text-sm font-semibold text-brand-700 group-hover:underline">View details<Icon name="chevron-right" size={16} /></span>
          </div>
        </div>
      </div>
    </article>
  )
}

export function DiscoverCardSkeletons({ count = 6 }: { count?: number }) {
  return (
    <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3 xl:gap-6" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="overflow-hidden rounded-2xl border border-neutral-100 bg-white">
          <div className="aspect-[16/9] animate-pulse bg-neutral-100" />
          <div className="flex flex-col gap-2 p-5">
            <div className="h-3 w-24 animate-pulse rounded bg-neutral-100" />
            <div className="h-5 w-4/5 animate-pulse rounded bg-neutral-100" />
            <div className="h-4 w-1/2 animate-pulse rounded bg-neutral-100" />
            <div className="mt-3 h-4 w-2/3 animate-pulse rounded bg-neutral-100" />
          </div>
        </li>
      ))}
    </ul>
  )
}
