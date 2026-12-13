import { Link } from 'react-router'
import type { CausePhoto } from '../../lib/causeImages'
import { CAUSE_LABELS, formatDateTime, spotsLabel } from '../../lib/format'
import { placeLine } from '../../lib/discover'
import type { OpportunityCard } from '../../lib/platform'
import { CompensationBadge } from '../cards'
import { CoverImage } from '../CoverImage'
import { Icon } from '../Icon'
import { OrgTrustBadge } from '../OrgTrustBadge'

const fact = 'inline-flex items-center gap-1.5 text-sm text-ink-700'

/**
 * Discover result card. The photo is a licensed, self-hosted illustration of the cause (see lib/causeImages),
 * never a picture of this organization; every other value comes from `search_opportunities`.
 */
export function DiscoverCard({ o, now, photo, linkState }: { o: OpportunityCard; now: number; photo?: CausePhoto; linkState?: unknown }) {
  const to = `/opportunities/${o.id}`
  const spots = o.selection_mode === 'open' ? spotsLabel(o.open_spots, o.upcoming_shifts) : null
  const deadline = o.application_deadline ? new Date(o.application_deadline).getTime() : null
  const deadlineSoon = deadline !== null && deadline > now && deadline - now < 3 * 86_400_000
  const skills = o.skills_wanted.slice(0, 3)
  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-neutral-100 bg-white shadow-[0_1px_2px_rgba(20,26,34,0.04)] transition-[border-color,box-shadow] hover:border-brand-600/40 hover:shadow-[0_6px_20px_rgba(20,26,34,0.07)]">
      <CoverImage cause={o.cause} fallback={photo} className="aspect-[16/9] h-auto" />
      <div className="flex flex-1 flex-col p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-700">{CAUSE_LABELS[o.cause]}</p>
        <h3 className="mt-1.5 text-[17px] font-bold leading-snug text-ink-900">
          {/* The whole card is clickable through this link's ::after; inner links sit above it. */}
          <Link to={to} state={linkState} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none group-focus-within:underline">{o.title}</Link>
        </h3>
        <p className="mt-1 flex min-w-0 items-center gap-1.5 text-sm text-ink-500">
          <Link to={`/organizations/${o.org_slug}`} className="relative z-10 truncate hover:text-brand-700 hover:underline">{o.org_name}</Link>
          <span className="relative z-10 shrink-0"><OrgTrustBadge name={o.org_name} status="verified" compact /></span>
        </p>
        <ul className="mt-3 flex flex-col gap-1">
          <li className={fact}><Icon name="map-pin" size={15} className="shrink-0 text-ink-500" />{placeLine(o)}</li>
          <li className={fact}><Icon name="calendar" size={15} className="shrink-0 text-ink-500" />{o.next_shift_at ? `Next shift ${formatDateTime(o.next_shift_at)}` : 'No shift scheduled yet'}</li>
        </ul>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <CompensationBadge type={o.compensation_type} />
          <span className="inline-flex items-center gap-1 rounded-full border border-neutral-100 bg-white px-2.5 py-0.5 text-xs font-semibold text-ink-700">
            <Icon name={o.selection_mode === 'application' ? 'file-text' : 'check'} size={13} />{o.selection_mode === 'application' ? 'Apply · selection' : 'Instant sign-up'}
          </span>
          {skills.map((s) => <span key={s} className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-ink-700">{s}</span>)}
          {o.skills_wanted.length > skills.length && <span className="px-1 py-0.5 text-xs text-ink-500">+{o.skills_wanted.length - skills.length} more</span>}
        </div>
        <div className="mt-auto pt-4"><div className="flex items-end justify-between gap-3 border-t border-neutral-100 pt-3">
          <div className="min-w-0 text-sm">
            {o.application_deadline
              ? <p className={deadlineSoon ? 'font-semibold text-amber-900' : 'text-ink-700'}>{deadline !== null && deadline <= now ? 'Applications closed' : `Apply by ${formatDateTime(o.application_deadline)}`}</p>
              : spots ? <p className={spots.tone === 'warn' ? 'font-semibold text-amber-900' : 'text-ink-700'}>{spots.text}</p>
              : <p className="text-ink-500">{o.selection_mode === 'application' ? 'Rolling applications' : 'Seats not listed yet'}</p>}
          </div>
          <span aria-hidden className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-brand-700">View details<Icon name="chevron-right" size={16} /></span>
        </div></div>
      </div>
    </article>
  )
}

export function DiscoverCardSkeletons({ count = 6 }: { count?: number }) {
  return (
    <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3" aria-hidden>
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
