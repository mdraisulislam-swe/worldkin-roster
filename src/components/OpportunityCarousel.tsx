import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useQueries, useQuery } from '@tanstack/react-query'
import { Icon } from './Icon'
import { CompensationBadge } from './cards'
import { pickCardPhotos, type CausePhoto } from '../lib/causeImages'
import { CoverImage } from './CoverImage'
import { OrgTrustBadge } from './OrgTrustBadge'
import { APPROVED_SHORT } from '../lib/orgTrust'
import { searchOpportunities, type OpportunityCard } from '../lib/platform'
import { getShiftAvailability } from '../lib/api'
import { MODE_LABELS } from '../lib/format'
import { countryName } from '../lib/geo'
import { opportunitySeats, seatAction, type ShiftSeats } from '../lib/seats'
import { useNow } from '../lib/useNow'
import { demoAvailability, demoOpportunities, isDemoId } from '../lib/previewDemo'

const dateFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

/**
 * Homepage "Opportunities near you": published listings from approved organizations (search_opportunities),
 * with seats from shift_availability. Nothing is hardcoded; the section is hidden when there are no listings.
 */
export function OpportunityCarousel() {
  const now = useNow(60_000)
  const list = useQuery({ queryKey: ['home', 'carousel'], queryFn: async () => {
    const rows = (await searchOpportunities({ sort: 'soonest', pageSize: 8 })).rows
    // Preview builds only (staging project): fill an empty feed with labelled demo cards. Production: real rows only.
    return __WK_PREVIEW_DEMO__ && rows.length === 0 ? demoOpportunities() : rows
  } })
  const opps = list.data ?? []
  const photos = pickCardPhotos(opps.map((o) => ({ id: o.id, cause: o.cause, title: o.title })))
  const seats = useQueries({
    queries: opps.map((o) => ({ queryKey: ['availability', o.id], queryFn: () => (__WK_PREVIEW_DEMO__ && isDemoId(o.id) ? Promise.resolve(demoAvailability(o.id)) : getShiftAvailability(o.id)), staleTime: 60_000 })),
  })
  const track = useRef<HTMLUListElement>(null)
  const [edge, setEdge] = useState({ start: true, end: true })
  const sync = useCallback(() => {
    const t = track.current; if (!t) return
    setEdge({ start: t.scrollLeft <= 8, end: t.scrollLeft + t.clientWidth >= t.scrollWidth - 8 })
  }, [])
  useEffect(() => {
    const t = track.current; if (!t) return
    sync()
    const ro = new ResizeObserver(sync); ro.observe(t)
    return () => ro.disconnect()
  }, [sync, opps.length])
  const step = (dir: 1 | -1) => {
    const t = track.current; if (!t) return
    const card = t.querySelector('li')
    const by = card ? card.getBoundingClientRect().width + 16 : t.clientWidth
    t.scrollBy({ left: dir * by, behavior: 'smooth' })
  }

  if (list.isPending) return null
  if (list.isError || opps.length === 0) {
    // Empty state: the approved section keeps its place; no listing is invented.
    return (
      <section aria-labelledby="near-h" className="min-w-0">
        <div className="mb-4">
          <h2 id="near-h" className="text-title font-bold tracking-tight">Opportunities near you</h2>
          <p className="mt-1 text-sm text-ink-500">Open roles from approved organizations. {APPROVED_SHORT}</p>
        </div>
        <div className="grid min-h-[220px] place-items-center rounded-2xl border border-dashed border-[#D8D4C8] bg-[#F6F4EE] px-6 py-10 text-center">
          <div className="max-w-md">
            <p className="font-display text-lg font-bold text-[#1F2A24]">{list.isError ? 'Opportunities could not be loaded right now' : 'No open opportunities right now'}</p>
            <p className="mt-1.5 text-[15px] leading-relaxed text-ink-700">{list.isError ? 'Please try again in a moment.' : 'New roles appear here as soon as approved organizations publish them.'}</p>
            <Link to="/explore" className="mt-5 inline-flex min-h-11 items-center rounded-lg border border-[#183F35] bg-white px-4 text-[14.5px] font-semibold text-[#183F35] hover:bg-[#E8EDE5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#183F35]">Browse all opportunities</Link>
          </div>
        </div>
      </section>
    )
  }
  return (
    <section aria-labelledby="near-h" className="min-w-0">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div>
          <h2 id="near-h" className="text-title font-bold tracking-tight">Opportunities near you</h2>
          <p className="mt-1 text-sm text-ink-500">Open roles from approved organizations. Seats update as volunteers confirm. {APPROVED_SHORT}</p>
        </div>
        <Link to="/explore" className="inline-flex min-h-9 items-center whitespace-nowrap text-[15px] font-semibold text-brand-700 underline underline-offset-4">View all</Link>
      </div>
      <div className="relative md:pr-16">
        <ul ref={track} onScroll={sync} aria-label="Featured opportunities"
          className="relative flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {opps.map((o, i) => (
            <li key={o.id} className="w-full shrink-0 snap-start sm:w-[calc((100%-1rem)/2)] lg:w-[calc((100%-2rem)/3)] 2xl:w-[calc((100%-3rem)/4)]">
              <OppCard o={o} photo={photos.get(o.id)} shifts={(seats[i]?.data ?? null) as ShiftSeats[] | null} loading={!!seats[i]?.isPending} now={now} />
            </li>
          ))}
        </ul>
        <div className="pointer-events-none absolute inset-y-0 right-0 hidden w-14 flex-col items-center justify-center gap-2 md:flex">
          {([[-1, 'Previous opportunities', 'rotate-180', edge.start], [1, 'Next opportunities', '', edge.end]] as const).map(([dir, label, rot, disabled]) => (
            <button key={dir} type="button" aria-label={label} disabled={disabled} onClick={() => step(dir)}
              className="pointer-events-auto grid h-11 w-11 place-items-center rounded-xl border border-neutral-100 bg-white text-ink-900 shadow-card transition hover:border-brand-600 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-neutral-100 disabled:hover:text-ink-900">
              <Icon name="chevron-right" size={20} className={rot} />
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}

function OppCard({ o, photo, shifts, loading, now }: { o: OpportunityCard; photo?: CausePhoto; shifts: ShiftSeats[] | null; loading: boolean; now: number }) {
  const s = shifts ? opportunitySeats(shifts, now) : null
  const where = o.mode === 'remote' ? 'Online' : [o.city, o.country_code ? countryName(o.country_code) : null].filter(Boolean).join(', ') || MODE_LABELS[o.mode]
  const when = s?.next ? `${dateFmt.format(new Date(s.next.starts_at))} · ${timeFmt.format(new Date(s.next.starts_at))}` : o.next_shift_at ? dateFmt.format(new Date(o.next_shift_at)) : 'Dates to be announced'
  const apply = o.selection_mode === 'application'
  const to = `/opportunities/${o.id}`
  const btn = 'inline-flex min-h-10 w-full items-center justify-center rounded-lg px-4 text-sm font-semibold'
  const state = seatAction(s)
  let action
  if (state === 'full') action = <span className={`${btn} cursor-not-allowed bg-neutral-100 text-ink-500`} aria-disabled="true">Full · no seats left</span>
  else if (state === 'waitlist') action = <Link to={to} className={`${btn} border border-brand-700 text-brand-700 hover:bg-brand-50`}>{apply ? 'Apply · waitlist only' : 'Join waitlist'}</Link>
  else action = <Link to={to} className={`${btn} bg-brand-700 text-white hover:bg-brand-800`}>{apply ? 'Apply' : 'Open sign-up'}</Link>

  return (
    <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-neutral-100 bg-white shadow-card">
      <div className="relative">
        <CoverImage url={(o as { banner_url?: string | null }).banner_url} cause={o.cause} fallback={photo} className="aspect-[16/9] h-auto" />
        <span className="absolute right-3 top-3 rounded-full bg-white/95 px-2.5 py-0.5 text-xs font-semibold text-ink-900 shadow-sm">{MODE_LABELS[o.mode]}</span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <p className="flex min-w-0 items-center gap-1 text-[13px] text-ink-500">
          <span className="truncate">{o.org_name}</span>
          <OrgTrustBadge name={o.org_name} status="verified" compact />
        </p>
        <h3 className="line-clamp-2 font-semibold leading-snug text-ink-900 sm:text-[17px]"><Link to={to} className="hover:text-brand-700 hover:underline">{o.title}</Link></h3>
        {s?.next?.title && <p className="truncate text-[13px] text-ink-700"><span className="text-ink-500">Role:</span> {s.next.title}</p>}
        <p className="flex items-center gap-1.5 text-[13px] text-ink-500"><Icon name="map-pin" size={14} /><span className="truncate">{where}</span></p>
        <p className="flex items-center gap-1.5 text-[13px] text-ink-500"><Icon name="calendar" size={14} /><span className="truncate">{when}</span></p>
        <div><CompensationBadge type={o.compensation_type} /></div>
        <div className="mt-auto pt-2">
          {loading ? <p className="h-9 animate-pulse rounded bg-neutral-100" aria-label="Loading seats" />
            : s && s.shifts > 0 ? (
              <>
                <div className="h-2 overflow-hidden rounded-full bg-neutral-100" role="progressbar" aria-valuemin={0} aria-valuemax={s.capacity} aria-valuenow={s.confirmed} aria-label="Seats confirmed">
                  <div className="h-full rounded-full bg-emerald-600" style={{ width: `${s.pct}%` }} />
                </div>
                <p className="mt-1.5 flex justify-between gap-2 text-xs text-ink-500">
                  <span><strong className="text-ink-900">{s.confirmed}</strong> confirmed</span>
                  <span className={s.full ? 'font-semibold text-amber-800' : ''}>{s.full ? (s.waitlistOpen ? 'Full · waitlist open' : 'Full') : `${s.left} seat${s.left === 1 ? '' : 's'} left`}</span>
                </p>
              </>
            ) : <p className="text-xs text-ink-500">No upcoming shifts scheduled yet.</p>}
          <div className="mt-3">{action}</div>
        </div>
      </div>
    </article>
  )
}
