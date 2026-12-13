import { Link } from 'react-router'
import type { CausePhoto } from '../../lib/causeImages'
import { CAUSE_LABELS } from '../../lib/format'
import { countryName } from '../../lib/geo'
import { openLabel } from '../../lib/orgDirectory'
import { isDemoOrg } from '../../lib/orgTrust'
import { ORG_TYPE_LABELS, type OrgCard } from '../../lib/platform'
import { CoverImage } from '../CoverImage'
import { OrgLogo } from '../cards'
import { Icon } from '../Icon'

/**
 * Organization card system. One anatomy: cover, logo, name, type and cause, place, approval, real open count.
 * The cover is the organization's own when it has one; otherwise a licensed cause illustration (never their photo).
 */
const orgPlace = (o: { city: string | null; country_code: string }) => (o.city ? `${o.city}, ${o.country_code}` : countryName(o.country_code))

/** "Approved to publish" (never "verified") plus a Demo marker for demo records. */
export function ApprovalBadges({ name, className = '' }: { name: string; className?: string }) {
  return (
    <span className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      <span className="inline-flex items-center gap-1 rounded-md bg-mint-100 px-2 py-0.5 text-xs font-semibold text-forest-900"><Icon name="shield-check" size={12} />Approved to publish</span>
      {isDemoOrg(name) && <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-200">Demo</span>}
    </span>
  )
}

const shell = 'group relative overflow-hidden rounded-2xl border border-neutral-100 bg-white shadow-[0_1px_2px_rgba(20,26,34,0.04)] transition-[border-color,box-shadow] hover:border-brand-600/40 hover:shadow-[0_8px_24px_rgba(20,26,34,0.08)]'
const nameLink = (o: OrgCard, cls: string) => (
  <Link to={`/organizations/${o.slug}`} className={`after:absolute after:inset-0 after:content-[''] focus-visible:outline-none group-focus-within:underline ${cls}`}>{o.name}</Link>
)
const displayName = (n: string) => n.replace(/\s*\(Demo\)\s*$/i, '')

/** B · Standard: cover, overlapping logo, identity and the real open count. */
export function OrgGridCard({ o, photo }: { o: OrgCard; photo?: CausePhoto }) {
  return (
    <article className={`${shell} flex h-full flex-col`}>
      <CoverImage url={null} cause={o.cause} fallback={photo} className="aspect-[16/7] h-auto" />
      <div className="relative flex flex-1 flex-col px-5 pb-5">
        <div className="-mt-8 mb-3 w-fit rounded-xl bg-white p-1 shadow-sm"><OrgLogo name={o.name} url={o.logo_url} size={56} /></div>
        <h3 className="text-[19px] font-bold leading-snug text-ink-900">{nameLink({ ...o, name: displayName(o.name) }, '')}</h3>
        <p className="mt-1 text-sm text-ink-500">{ORG_TYPE_LABELS[o.org_type]} · {CAUSE_LABELS[o.cause]}</p>
        <p className="mt-0.5 flex items-center gap-1 text-sm text-ink-500"><Icon name="map-pin" size={13} />{orgPlace(o)}</p>
        {o.description && <p className="mt-3 line-clamp-2 text-sm text-ink-700">{o.description}</p>}
        <div className="mt-auto flex items-center justify-between gap-3 pt-4">
          <ApprovalBadges name={o.name} />
          <span className={`shrink-0 text-sm font-semibold ${o.published_opportunities > 0 ? 'text-brand-700' : 'text-ink-500'}`}>{openLabel(o.published_opportunities)}</span>
        </div>
      </div>
    </article>
  )
}

/** C · Compact row: dense lists and narrow side columns. */
export function OrgCompactCard({ o }: { o: OrgCard }) {
  return (
    <article className={`${shell} flex items-center gap-3 p-3`}>
      <OrgLogo name={o.name} url={o.logo_url} size={44} />
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-[15px] font-bold text-ink-900">{nameLink({ ...o, name: displayName(o.name) }, '')}</h3>
        <p className="truncate text-xs text-ink-500">{CAUSE_LABELS[o.cause]} · {orgPlace(o)}</p>
      </div>
      <span className="shrink-0 text-xs font-semibold text-brand-700">{openLabel(o.published_opportunities)}</span>
    </article>
  )
}

export function OrgCardSkeletons({ count = 6 }: { count?: number }) {
  return (
    <ul aria-hidden className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3 xl:gap-6">
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="overflow-hidden rounded-2xl border border-neutral-100 bg-white">
          <div className="aspect-[16/7] animate-pulse bg-neutral-100" />
          <div className="px-5 pb-5">
            <div className="-mt-8 mb-3 h-14 w-14 animate-pulse rounded-xl border-4 border-white bg-neutral-100" />
            <div className="h-5 w-3/4 animate-pulse rounded bg-neutral-100" /><div className="mt-2 h-4 w-1/2 animate-pulse rounded bg-neutral-100" />
            <div className="mt-5 h-6 w-36 animate-pulse rounded-md bg-neutral-100" />
          </div>
        </li>
      ))}
    </ul>
  )
}
