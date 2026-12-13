import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { Constants } from '../lib/database.types'
import { CAUSE_LABELS, MODE_LABELS, startsIn } from '../lib/format'
import { COMPENSATION_LABELS } from '../lib/platform'
import { cancelSignup, getShiftAvailability, joinShift } from '../lib/api'
import { eventTitle, getEvent, getRecentEvents, getUpcomingEvents, type PublicEvent } from '../lib/events'
import {
  EMPTY_EVENT_FILTERS, countEventFilters, eventChips, eventDay, eventPhase, eventTime, matchesEvent, placeOptions,
  readEventFilters, writeEventFilters, type EventFilters,
} from '../lib/eventFilters'
import { CAUSE_PHOTOS, pickCardPhotos } from '../lib/causeImages'
import { downloadIcs } from '../lib/calendar'
import { toAppError } from '../lib/errors'
import { useNow } from '../lib/useNow'
import { countryName } from '../lib/geo'
import { seatStats } from '../lib/seats'
import { useDialog } from '../components/dialog'
import { CompensationBadge, OrgLogo } from '../components/cards'
import { Alert, Button, CapacityMeter, EmptyState, ErrorState, LoadingState, PageHeader, buttonClass } from '../components/ui'
import { Icon } from '../components/Icon'
import { OrgTrustBadge, OrgTrustNote } from '../components/OrgTrustBadge'
import { CoverImage } from '../components/CoverImage'
import { EventArchiveTile, EventCardSkeletons, EventGridCard, EventListCard, EventStatusBadge, FeaturedEventCard } from '../components/events/EventCards'
import { ActiveEventChips, EventFilterBar, EventFilterSheet } from '../components/events/EventFilters'

const UPCOMING_STEP = 8
const ARCHIVE_PREVIEW = 10
const photosFor = (list: PublicEvent[]) => pickCardPhotos(list.filter((e) => e.opportunities).map((e) => ({ id: e.id, cause: e.opportunities!.cause, title: `${e.opportunities!.title} ${eventTitle(e)}` })))
const field = 'min-h-11 w-full rounded-lg border border-line bg-white px-3 text-[15px] text-ink-900 outline-none placeholder:text-ink-500/80 focus:border-brand-600 focus:ring-3 focus:ring-brand-600/25'

/** Public events: real scheduled shifts of published opportunities (RLS-filtered), with one URL-backed filter state. */
export function EventsPage() {
  const now = useNow(60_000)
  const [params, setParams] = useSearchParams()
  const f = useMemo(() => readEventFilters(params), [params])
  const upcomingQ = useQuery({ queryKey: ['events', 'upcoming'], queryFn: () => getUpcomingEvents(Date.now()) })
  const recentQ = useQuery({ queryKey: ['events', 'recent'], queryFn: () => getRecentEvents(Date.now()) })
  const [sheetOpen, setSheetOpen] = useState(false)
  const [upcomingShown, setUpcomingShown] = useState(UPCOMING_STEP)
  const [archiveAll, setArchiveAll] = useState(false)

  const apply = (next: EventFilters) => { setParams(writeEventFilters(next), { replace: true }); setUpcomingShown(UPCOMING_STEP) }
  const reset = () => apply(EMPTY_EVENT_FILTERS)

  const all = useMemo(() => [...(upcomingQ.data ?? []), ...(recentQ.data ?? [])], [upcomingQ.data, recentQ.data])
  const places = useMemo(() => placeOptions(all), [all])
  const placeLabel = (v: string) => places.find((p) => p.value === v)?.label ?? v
  const photos = useMemo(() => photosFor(all), [all])

  const upcomingAll = (upcomingQ.data ?? []).filter((e) => new Date(e.ends_at).getTime() > now)
  const upcoming = f.status === 'completed' ? [] : upcomingAll.filter((e) => matchesEvent(e, f))
  const recent = f.status === 'upcoming' ? [] : (recentQ.data ?? []).filter((e) => matchesEvent(e, f))
  const loading = upcomingQ.isPending || recentQ.isPending
  const failed = upcomingQ.isError || recentQ.isError
  const total = upcoming.length + recent.length
  const active = countEventFilters(f) + (f.q ? 1 : 0)
  const chips = eventChips(f, placeLabel)
  const [featured, ...moreUpcoming] = upcoming
  const archive = archiveAll ? recent : recent.slice(0, ARCHIVE_PREVIEW)

  const countText = loading ? 'Loading events…' : failed ? '' : active ? `${total} event${total === 1 ? '' : 's'} match${total === 1 ? 'es' : ''} your filters` : `${total} event${total === 1 ? '' : 's'}`

  return (
    <div className="flex flex-col gap-10 lg:gap-14">
      {/* Editorial hero with search */}
      <section aria-labelledby="events-h" className="grid items-center gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-12">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-brand-700">Events</p>
          <h1 id="events-h" className="mt-3 font-display text-[2.15rem] font-extrabold leading-[1.06] tracking-tight text-forest-900 sm:text-5xl lg:text-[3.4rem]">
            Discover events.<br />Connect with people.<br />Create impact.
          </h1>
          <p className="mt-4 max-w-xl text-[16px] leading-relaxed text-ink-700 sm:text-lg">Shifts and activities from approved organizations on Worldkin Roster. Open an event to see the details and register.</p>
          <form role="search" key={`${f.q}|${f.cause}|${f.place}`} className="mt-6 grid gap-2 rounded-2xl border border-neutral-100 bg-white p-2 shadow-[0_1px_2px_rgba(20,26,34,0.04)] sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
            onSubmit={(e) => {
              e.preventDefault()
              const d = new FormData(e.currentTarget)
              apply({ ...f, q: String(d.get('q') ?? '').trim(), cause: (String(d.get('cause') ?? '') as EventFilters['cause']), place: String(d.get('place') ?? '') })
            }}>
            <label className="relative block">
              <span className="sr-only">Search events or organizations</span>
              <Icon name="search" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
              <input name="q" type="search" defaultValue={f.q} placeholder="Event or organization" className={`${field} border-transparent pl-10`} />
            </label>
            <label className="block"><span className="sr-only">Cause</span>
              <select name="cause" defaultValue={f.cause} className={`${field} border-transparent sm:border-l-line`}>
                <option value="">All causes</option>
                {Constants.public.Enums.cause_category.map((c) => <option key={c} value={c}>{CAUSE_LABELS[c]}</option>)}
              </select>
            </label>
            <label className="block"><span className="sr-only">Location</span>
              <select name="place" defaultValue={f.place} className={`${field} border-transparent`}>
                <option value="">Anywhere</option>
                {places.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
              </select>
            </label>
            <Button type="submit">Find events</Button>
          </form>
          {!loading && !failed && (
            <p className="mt-4 text-sm text-ink-500">
              <span className="font-semibold text-ink-900">{upcomingAll.length}</span> upcoming · <span className="font-semibold text-ink-900">{recentQ.data?.length ?? 0}</span> held in the last 60 days
            </p>
          )}
        </div>
        {/* Illustrative, licensed cause photos (decorative); hidden on small screens to keep search first. */}
        <div aria-hidden className="hidden grid-cols-2 gap-3 lg:grid">
          <img src={CAUSE_PHOTOS.community_development.src} alt="" className="col-span-2 aspect-[16/9] w-full rounded-2xl object-cover" />
          <img src={CAUSE_PHOTOS.environment.src} alt="" loading="lazy" className="aspect-[3/2] w-full rounded-2xl object-cover" />
          <img src={CAUSE_PHOTOS.education.src} alt="" loading="lazy" className="aspect-[3/2] w-full rounded-2xl object-cover" />
        </div>
      </section>

      {/* Explore by cause */}
      <section aria-labelledby="cause-h">
        <div className="mb-4 flex items-end justify-between gap-3">
          <h2 id="cause-h" className="font-display text-2xl font-bold text-forest-900 sm:text-3xl">Explore by cause</h2>
          {f.cause && <button type="button" onClick={() => apply({ ...f, cause: '' })} className="min-h-9 text-sm font-semibold text-brand-700 hover:underline">All causes</button>}
        </div>
        <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:mx-0 lg:grid lg:grid-cols-6 lg:overflow-visible lg:px-0 [scrollbar-width:thin]">
          {Constants.public.Enums.cause_category.map((c) => {
            const on = f.cause === c
            return (
              <li key={c} className="w-32 shrink-0 snap-start sm:w-36 lg:w-auto">
                <button type="button" aria-pressed={on} onClick={() => apply({ ...f, cause: on ? '' : c })} className="group block w-full text-left">
                  <span className={`block overflow-hidden rounded-xl ring-offset-2 transition ${on ? 'ring-2 ring-brand-700' : 'group-hover:ring-2 group-hover:ring-brand-600/40'}`}>
                    <img src={CAUSE_PHOTOS[c].src} alt="" loading="lazy" className="aspect-[3/2] w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                  </span>
                  <span className={`mt-2 block text-sm ${on ? 'font-bold text-brand-800' : 'font-medium text-ink-900'}`}>{CAUSE_LABELS[c]}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </section>

      {/* One filter state: bar (desktop), sheet button (mobile), chips, count */}
      <section aria-labelledby="results-h" className="flex flex-col gap-4 border-y border-neutral-100 py-4">
        <h2 id="results-h" className="sr-only">Event results</h2>
        <div className="flex flex-wrap items-center gap-3">
          <div className="hidden lg:block"><EventFilterBar f={f} places={places} onChange={apply} /></div>
          <button type="button" onClick={() => setSheetOpen(true)} aria-haspopup="dialog" className={buttonClass({ variant: 'secondary', className: 'lg:hidden' })}>
            <Icon name="sliders" size={18} />Filters{countEventFilters(f) > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-brand-700 px-1.5 text-xs text-white">{countEventFilters(f)}</span>}
          </button>
          <p className="ml-auto text-sm font-medium text-ink-700" aria-live="polite">{countText}</p>
        </div>
        <ActiveEventChips chips={chips} onReset={reset} onRemove={(k) => apply({ ...f, [k]: '' })} />
      </section>

      {loading && <EventCardSkeletons count={4} />}
      {!loading && failed && (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6">
          <h3 className="font-display text-xl font-bold text-rose-900">We couldn’t load events</h3>
          <p className="mt-1 text-rose-900/80">Check your connection and try again. Your filters are kept.</p>
          <Button variant="danger" className="mt-4" onClick={() => { void upcomingQ.refetch(); void recentQ.refetch() }}>Try again</Button>
        </div>
      )}
      {!loading && !failed && total === 0 && (
        <div className="rounded-2xl border border-neutral-100 bg-white p-8">
          <h3 className="font-display text-2xl font-bold text-forest-900">{active ? 'No events match these filters' : 'No events yet'}</h3>
          <p className="mt-2 text-ink-700">{active ? 'Try removing a filter or searching for something broader.' : 'Events appear here as approved organizations schedule shifts.'}</p>
          {active ? <Button className="mt-5" onClick={reset}>Reset filters</Button> : <Link to="/explore" className={buttonClass({ className: 'mt-5' })}>Explore opportunities</Link>}
        </div>
      )}

      {!loading && !failed && upcoming.length > 0 && (
        <section aria-labelledby="upcoming-h">
          <h2 id="upcoming-h" className="font-display text-3xl font-bold text-forest-900 sm:text-4xl">Upcoming</h2>
          <p className="mt-1 text-sm text-ink-500">{eventDay(featured.starts_at)}{upcoming.length > 1 ? ` · ${upcoming.length} events in the next 60 days` : ''}</p>
          <div className="mt-5"><FeaturedEventCard e={featured} now={now} photo={photos.get(featured.id)} /></div>
          {moreUpcoming.length > 0 && (
            <>
              <ul className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {moreUpcoming.slice(0, upcomingShown).map((e) => <li key={e.id}><EventGridCard e={e} now={now} photo={photos.get(e.id)} /></li>)}
              </ul>
              {moreUpcoming.length > upcomingShown && (
                <div className="mt-6 flex justify-center">
                  <Button variant="secondary" onClick={() => setUpcomingShown((n) => n + UPCOMING_STEP)}>Show more upcoming events ({moreUpcoming.length - upcomingShown} more)</Button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {!loading && !failed && recent.length > 0 && (
        <section aria-labelledby="recent-h" className="-mx-4 bg-mint-100/60 px-4 py-10 sm:-mx-6 sm:px-6 lg:-mx-8 lg:rounded-3xl lg:px-8 xl:-mx-0 xl:px-10">
          <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="recent-h" className="font-display text-3xl font-bold text-forest-900 sm:text-4xl">Recently held</h2>
              <p className="mt-1 text-sm text-ink-500">A community archive of events from the last 60 days. Attendance is confirmed by each organization.</p>
            </div>
            {recent.length > ARCHIVE_PREVIEW && (
              <button type="button" onClick={() => setArchiveAll((v) => !v)} aria-expanded={archiveAll} className={buttonClass({ variant: 'secondary' })}>
                {archiveAll ? 'Show fewer' : `View all ${recent.length}`}
              </button>
            )}
          </div>
          <ul className="flex flex-col gap-3 sm:hidden">
            {archive.map((e) => <li key={e.id}><EventListCard e={e} now={now} photo={photos.get(e.id)} /></li>)}
          </ul>
          <ul className="hidden gap-4 sm:grid sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {archive.map((e) => <li key={e.id}><EventArchiveTile e={e} now={now} photo={photos.get(e.id)} /></li>)}
          </ul>
        </section>
      )}

      {/* Organization CTA */}
      <section aria-labelledby="org-cta-h" className="grid gap-5 rounded-2xl bg-forest-900 p-6 text-white sm:p-10 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
        <div>
          <h2 id="org-cta-h" className="font-display text-2xl font-bold sm:text-3xl">Publishing an event? Reach volunteers who care.</h2>
          <p className="mt-2 max-w-2xl text-white/80">Approved organizations can publish shifts, manage seats and confirm attendance.</p>
        </div>
        <Link to="/signup?as=organization" className={buttonClass({ variant: 'inverse', size: 'lg' })}>Register your organization</Link>
      </section>

      <EventFilterSheet open={sheetOpen} onClose={() => setSheetOpen(false)} f={f} places={places} onApply={apply} />
    </div>
  )
}

/** Event details: one public shift, its organization, and the existing join / cancel / apply workflows. */
export function EventDetailPage() {
  const { id = '' } = useParams()
  const now = useNow(60_000)
  const { session } = useAuth()
  const location = useLocation()
  const qc = useQueryClient()
  const dialog = useDialog()
  const [notice, setNotice] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null)
  const q = useQuery({ queryKey: ['event', id], queryFn: () => getEvent(id) })
  const oppId = q.data?.opportunity_id
  const orgId = q.data?.opportunities?.org_id
  // Same key as the opportunity page, so both share one cache and refresh together.
  const avail = useQuery({ queryKey: ['availability', oppId, session?.user.id], enabled: !!oppId, queryFn: () => getShiftAvailability(oppId!) })
  const more = useQuery({ queryKey: ['events', 'org', orgId], enabled: !!orgId, queryFn: () => getUpcomingEvents(Date.now(), { orgId: orgId!, limit: 7 }) })
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['availability', oppId] }); void qc.invalidateQueries({ queryKey: ['my-signups'] }) }
  const join = useMutation({
    mutationFn: (shiftId: string) => joinShift(shiftId),
    onSuccess: (r) => {
      setNotice(r.status === 'confirmed'
        ? { tone: 'success', text: r.replayed ? 'You were already confirmed for this event.' : 'You are registered for this event. Add it to your calendar.' }
        : { tone: 'info', text: `This event is full — you are #${r.waitlist_position} on the waitlist and will be promoted automatically if a seat frees up.` })
      refresh()
    },
    onError: (err) => { setNotice({ tone: 'error', text: toAppError(err).message }); refresh() },
  })
  const cancel = useMutation({
    mutationFn: (signupId: string) => cancelSignup(signupId),
    onSuccess: () => { setNotice({ tone: 'success', text: 'Your place was cancelled. If anyone was waiting, they have been promoted.' }); refresh() },
    onError: (err) => setNotice({ tone: 'error', text: toAppError(err).message }),
  })
  const registerRef = useRef<HTMLDivElement>(null)
  const [registerVisible, setRegisterVisible] = useState(false)
  useEffect(() => {
    const el = registerRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([entry]) => setRegisterVisible(entry.isIntersecting), { threshold: 0.2 })
    io.observe(el)
    return () => io.disconnect()
  }, [q.data])

  if (q.isPending) return <LoadingState label="Loading event" />
  if (q.isError) return <ErrorState message={toAppError(q.error).message} onRetry={() => q.refetch()} />
  if (!q.data || !q.data.opportunities) {
    return <><PageHeader title="Event not available" /><EmptyState title="This event can't be shown">It may have been cancelled, or its listing is no longer public. <Link className="text-brand-700 underline" to="/events">See all events</Link></EmptyState></>
  }
  const e = q.data, o = e.opportunities!, org = o.organizations
  const phase = eventPhase(e, now)
  const seat = avail.data?.find((s) => s.shift_id === e.id)
  const others = (more.data ?? []).filter((x) => x.id !== e.id).slice(0, 3)
  const photo = photosFor([e]).get(e.id)
  const byApplication = o.selection_mode === 'application'
  const mine = seat?.my_status === 'confirmed' || seat?.my_status === 'waitlisted'
  const full = !!seat && seat.open_spots <= 0 && seat.waitlisted >= seat.waitlist_limit
  const signInHref = `/signin?next=${encodeURIComponent(location.pathname)}`
  const placeText = o.mode === 'remote' ? 'Online' : [o.city, o.country_code ? countryName(o.country_code) : null].filter(Boolean).join(', ') || 'Shared after confirmation'
  const regStatus = phase === 'completed' ? 'Closed' : phase === 'live' ? 'In progress' : byApplication ? 'By application' : full ? 'Full' : 'Open'
  const steps = byApplication
    ? ['Sign in or create a free account', 'Apply on the opportunity page', 'Accept an offer for a shift', 'Attendance is confirmed by the organization']
    : ['Sign in or create a free account', 'Register for this shift', 'Get a seat, or join the waitlist', 'Attendance is confirmed by the organization']

  // The one primary registration action for this event.
  let primary: ReactNode
  if (phase !== 'upcoming') primary = null
  else if (byApplication) primary = <Link to={`/opportunities/${o.id}#apply`} className={buttonClass({ size: 'lg', className: 'w-full' })}>{session ? 'Apply on the opportunity page' : 'Sign in to apply'}</Link>
  else if (!session) primary = <Link to={signInHref} className={buttonClass({ size: 'lg', className: 'w-full' })}>Sign in to register</Link>
  else if (mine) primary = (
    <Button variant="secondary" size="lg" className="w-full" busy={cancel.isPending} onClick={async () => {
      if (seat && await dialog.confirm({ title: 'Cancel your place?', message: 'If the event is full, your seat goes to the first person on the waitlist.', confirmLabel: 'Cancel my place', danger: true })) cancel.mutate(seat.my_signup_id)
    }}>Cancel my place</Button>
  )
  else if (full) primary = <p className="rounded-lg bg-neutral-100 px-4 py-3 text-center text-sm font-semibold text-ink-700">Full · waitlist closed</p>
  else primary = <Button size="lg" className="w-full" busy={join.isPending} disabled={avail.isPending} onClick={() => join.mutate(e.id)}>{seat && seat.open_spots <= 0 ? 'Join the waitlist' : 'Register for this event'}</Button>
  const sticky = phase === 'upcoming' && !mine && !full

  const facts: [string, string][] = [
    ['Date', eventDay(e.starts_at)], ['Time', eventTime(e)], ['Location', placeText],
    ['Mode', MODE_LABELS[o.mode]], ['Compensation', COMPENSATION_LABELS[o.compensation_type]], ['Registration', regStatus],
  ]

  return (
    <div className={sticky ? 'pb-24 lg:pb-0' : ''}>
      <nav aria-label="Breadcrumb" className="mb-4 text-sm">
        <Link to="/events" className="inline-flex min-h-9 items-center gap-1 font-medium text-brand-700 hover:underline sm:hidden"><Icon name="chevron-right" size={15} className="rotate-180" />Events</Link>
        <ol className="hidden flex-wrap items-center gap-1.5 text-ink-500 sm:flex">
          <li><Link className="hover:text-brand-700 hover:underline" to="/events">Events</Link></li>
          <li aria-hidden>/</li>
          <li><Link className="hover:text-brand-700 hover:underline" to={`/events?cause=${o.cause}`}>{CAUSE_LABELS[o.cause]}</Link></li>
          <li aria-hidden>/</li>
          <li aria-current="page" className="max-w-md truncate text-ink-700">{eventTitle(e)}</li>
        </ol>
      </nav>

      <div className="relative -mx-4 sm:mx-0">
        <CoverImage url={o.banner_url} cause={o.cause} fallback={photo} className="aspect-[16/10] h-auto sm:aspect-[21/8] sm:rounded-2xl" />
        <div className="absolute left-4 top-4 flex flex-wrap gap-2 sm:left-5 sm:top-5">
          <EventStatusBadge phase={phase} />
          {phase === 'upcoming' && <span className="rounded-md bg-white/95 px-2 py-0.5 text-xs font-semibold text-forest-900">{startsIn(e.starts_at, now)}</span>}
        </div>
      </div>

      <div className="mt-6 grid gap-8 lg:mt-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-12">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-brand-700">{CAUSE_LABELS[o.cause]}</span>
            {org && <OrgTrustBadge name={org.name} status={org.status} />}
            <CompensationBadge type={o.compensation_type} />
          </div>
          <h1 className="mt-2 font-display text-3xl font-extrabold leading-tight tracking-tight text-forest-900 sm:text-4xl">{eventTitle(e)}</h1>
          {e.title && e.title.trim() !== o.title && <p className="mt-1 text-ink-500">Part of <Link className="font-medium text-brand-700 hover:underline" to={`/opportunities/${o.id}`}>{o.title}</Link></p>}
          {org && (
            <Link to={`/organizations/${org.slug}`} className="mt-4 inline-flex items-center gap-3 hover:underline">
              <OrgLogo name={org.name} url={org.logo_url} size={40} />
              <span className="min-w-0"><span className="block font-semibold text-ink-900">{org.name}</span><span className="block text-xs text-ink-500">Organization on Worldkin Roster</span></span>
            </Link>
          )}

          <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-neutral-100 bg-neutral-100 sm:grid-cols-3">
            {facts.map(([k, v]) => (
              <div key={k} className="bg-white p-4">
                <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500">{k}</dt>
                <dd className="mt-1 text-[15px] font-semibold text-ink-900">{v}</dd>
              </div>
            ))}
          </dl>

          <div aria-live="polite">{notice && <div className="mt-5"><Alert tone={notice.tone}>{notice.text}</Alert></div>}</div>

          <section aria-labelledby="about-h" className="mt-10">
            <h2 id="about-h" className="font-display text-2xl font-bold text-forest-900">About this event</h2>
            <p className="mt-3 whitespace-pre-line text-[16px] leading-relaxed text-ink-700">{o.description}</p>
            {o.compensation_type !== 'voluntary' && o.compensation_details && <p className="mt-3 text-[15px] text-ink-700"><span className="font-semibold text-ink-900">{COMPENSATION_LABELS[o.compensation_type]}:</span> {o.compensation_details}</p>}
          </section>

          {o.requirements && (
            <section aria-labelledby="elig-h" className="mt-10">
              <h2 id="elig-h" className="font-display text-2xl font-bold text-forest-900">Eligibility and requirements</h2>
              <p className="mt-3 whitespace-pre-line text-[16px] leading-relaxed text-ink-700">{o.requirements}</p>
            </section>
          )}

          {o.skills_wanted && o.skills_wanted.length > 0 && (
            <section aria-labelledby="skills-h" className="mt-10">
              <h2 id="skills-h" className="font-display text-2xl font-bold text-forest-900">Skills that help</h2>
              <ul className="mt-3 flex flex-wrap gap-2">{o.skills_wanted.map((s) => <li key={s} className="rounded-full bg-mint-100 px-3.5 py-1.5 text-sm font-semibold text-forest-900">{s}</li>)}</ul>
            </section>
          )}
          <p className="mt-8 text-sm text-ink-500">Attendance is confirmed by the organization after the event.</p>
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div ref={registerRef} id="register" className="scroll-mt-24 overflow-hidden rounded-2xl border border-neutral-100 bg-white shadow-[0_1px_2px_rgba(20,26,34,0.04)]">
            <div className="p-5 sm:p-6">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-brand-700">Registration</p>
              <h2 className="mt-1 font-display text-2xl font-bold text-forest-900">{byApplication ? 'Apply to take part' : 'Join this shift'}</h2>
              <p className="mt-2 text-sm text-ink-700">
                {phase === 'completed' ? 'This event has ended.' : phase === 'live' ? 'This event is in progress.' : `Registration ${regStatus.toLowerCase()}. ${startsIn(e.starts_at, now)}.`}
              </p>
              {seat && phase !== 'completed' && <div className="mt-4"><SeatSummary confirmed={Number(seat.confirmed)} capacity={seat.capacity} waitlisted={Number(seat.waitlisted)} /></div>}
              {mine && <p className="mt-3 rounded-lg bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-800">{seat?.my_status === 'confirmed' ? 'You are registered.' : 'You are on the waitlist.'}</p>}
              {primary && <div className="mt-5">{primary}</div>}
              {phase !== 'completed' && (
                <Button variant="ghost" className="mt-2 w-full" onClick={() => downloadIcs({ uid: e.id, title: eventTitle(e), startsAt: e.starts_at, endsAt: e.ends_at, description: `${o.title} · ${org?.name ?? 'Worldkin Roster'}`, location: o.mode === 'remote' ? undefined : placeText })}>
                  <Icon name="calendar" size={16} />Add to calendar
                </Button>
              )}
            </div>
            <div className="border-t border-neutral-100 p-5 sm:p-6">
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-500">How it works</p>
              <ol className="mt-3 flex flex-col gap-3">
                {steps.map((s, i) => (
                  <li key={s} className="flex items-start gap-3 text-sm text-ink-700">
                    <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-mint-100 text-xs font-bold text-forest-900">{i + 1}</span>{s}
                  </li>
                ))}
              </ol>
            </div>
          </div>
          <div className="mt-4 rounded-2xl bg-mint-100 p-5 text-sm text-forest-900">
            <p className="font-semibold">Safety first</p>
            <p className="mt-1 text-forest-900/80">
              {org && <><OrgTrustNote name={org.name} status={org.status} />{' '}</>}
              Something wrong with this event? <Link className="font-semibold underline" to={`/me/complaints?org=${o.org_id}&opportunity=${o.id}`}>Report a concern</Link>.
            </p>
          </div>
        </aside>
      </div>

      {others.length > 0 && (
        <section aria-labelledby="more-h" className="mt-14">
          <h2 id="more-h" className="font-display text-2xl font-bold text-forest-900">More from {org?.name ?? 'this organization'}</h2>
          <ul className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {others.map((x) => <li key={x.id}><EventGridCard e={x} now={now} photo={photosFor([x]).get(x.id)} /></li>)}
          </ul>
        </section>
      )}

      {sticky && !registerVisible && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-neutral-100 bg-white/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
          <a href="#register" className={buttonClass({ size: 'lg', className: 'w-full' })}>{byApplication ? 'How to apply' : session ? 'Register for this event' : 'Sign in to register'}</a>
        </div>
      )}
    </div>
  )
}

/** Capacity from confirmed participants only (shift_availability); pending applications and offers do not hold a seat. */
function SeatSummary({ confirmed, capacity, waitlisted }: { confirmed: number; capacity: number; waitlisted: number }) {
  const s = seatStats(confirmed, capacity)
  return (
    <div>
      <p className="flex items-baseline justify-between gap-2 text-sm"><span className={`font-semibold ${s.full ? 'text-amber-800' : 'text-emerald-800'}`}>{s.full ? 'Full — waitlist open' : `${s.left} seat${s.left === 1 ? '' : 's'} left`}</span><span className="text-ink-500">{confirmed} of {capacity} confirmed</span></p>
      <div className="mt-2"><CapacityMeter confirmed={confirmed} capacity={capacity} waitlisted={waitlisted} /></div>
    </div>
  )
}
