import { useEffect, useMemo, useRef, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useParams, useSearchParams } from 'react-router'
import { Constants } from '../lib/database.types'
import { CAUSE_LABELS, formatDateTime } from '../lib/format'
import { ORG_TYPES, ORG_TYPE_LABELS, getOrgFeedback, getOrganizationBySlug, listOrganizations, searchOpportunities } from '../lib/platform'
import { toAppError } from '../lib/errors'
import { useNow } from '../lib/useNow'
import { OrgLogo } from '../components/cards'
import { Button, EmptyState, ErrorState, LoadingState, PageHeader, StatusBadge, buttonClass } from '../components/ui'
import { getRecentEvents, getUpcomingEvents } from '../lib/events'
import { CoverImage } from '../components/CoverImage'
import { Icon } from '../components/Icon'
import { OrgTrustNote } from '../components/OrgTrustBadge'
import { isDemoOrg } from '../lib/orgTrust'
import { OrgOfferBlock } from '../components/SafetyPanels'
import { SAFETY_V2_LIVE } from '../lib/safety'
import { OrgRatingSummary } from '../components/OrgRatingSummary'
import { REVIEWS_V2_LIVE } from '../lib/reviews'
import { PublicChecks } from '../components/RecordShare'
import { RECORDS_V2_LIVE } from '../lib/records'
import { COUNTRY_OPTIONS, countryName } from '../lib/geo'
import { CAUSE_PHOTOS, pickCardPhotos } from '../lib/causeImages'
import {
  EMPTY_ORG_FILTERS, ORG_PAGE_SIZE, countOrgFilters, openLong, orgChips, readOrgFilters, readOrgPage, writeOrgFilters, type OrgFilters,
} from '../lib/orgDirectory'
import { ApprovalBadges, OrgCardSkeletons, OrgCompactCard, OrgGridCard } from '../components/organizations/OrgCards'
import { DiscoverCard, DiscoverCardSkeletons } from '../components/explore/DiscoverCard'
import { EventArchiveTile, EventGridCard } from '../components/events/EventCards'

const CAUSES = Constants.public.Enums.cause_category
const APPROVAL_MEANING = 'Approved to publish means an organization may publish opportunities on Worldkin Roster. It does not confirm government registration or safeguarding.'
const field = 'min-h-11 w-full rounded-lg border border-line bg-white px-3 text-[15px] text-ink-900 outline-none placeholder:text-ink-500/80 focus:border-brand-600 focus:ring-3 focus:ring-brand-600/25'
const label = 'mb-1 block text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-500'
const chipCls = (on: boolean) => `inline-flex min-h-10 items-center rounded-full border px-3.5 text-sm font-medium ${on ? 'border-forest-900 bg-forest-900 text-white' : 'border-line bg-white text-ink-700 hover:border-brand-600'}`
const countryLabel = (c: string) => COUNTRY_OPTIONS.find((o) => o.value === c)?.label ?? c

/** Mobile filter sheet: edits a draft of the same URL state; the apply button applies it. */
function OrgFilterSheet({ open, onClose, f, onApply }: { open: boolean; onClose: () => void; f: OrgFilters; onApply: (f: OrgFilters) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(f)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) { setDraft(f); d.showModal(); document.documentElement.style.overflow = 'hidden' }
    if (!open && d.open) d.close()
    return () => { document.documentElement.style.overflow = '' }
  }, [open, f])
  const toggle = <K extends 'cause' | 'type'>(k: K, v: OrgFilters[K]) => setDraft((d) => ({ ...d, [k]: d[k] === v ? '' : v }))
  return (
    <dialog ref={ref} aria-labelledby="org-sheet-h" onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      className="fixed inset-x-0 bottom-0 top-auto m-0 flex max-h-[88dvh] w-full max-w-full flex-col rounded-t-2xl bg-white p-0 text-ink-900 shadow-2xl backdrop:bg-ink-900/45 [&:not([open])]:hidden">
      <div className="relative flex items-center justify-between border-b border-neutral-100 px-5 pb-3 pt-5">
        <span aria-hidden className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-neutral-100" />
        <h2 id="org-sheet-h" className="font-display text-xl font-bold">Filters</h2>
        <div className="flex items-center gap-1">
          <button type="button" disabled={countOrgFilters(draft) === 0} onClick={() => setDraft({ ...EMPTY_ORG_FILTERS, q: draft.q })} className="min-h-11 px-3 text-sm font-semibold text-brand-700 disabled:text-ink-500/60">Clear all</button>
          <button type="button" aria-label="Close filters" className="grid h-11 w-11 place-items-center rounded-full border border-line" onClick={onClose}><Icon name="x" size={20} /></button>
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-5 py-5">
        <fieldset><legend className={label}>Cause</legend>
          <div className="flex flex-wrap gap-2">{CAUSES.map((c) => <button key={c} type="button" aria-pressed={draft.cause === c} className={chipCls(draft.cause === c)} onClick={() => toggle('cause', c)}>{CAUSE_LABELS[c]}</button>)}</div>
        </fieldset>
        <fieldset><legend className={label}>Type</legend>
          <div className="flex flex-wrap gap-2">{ORG_TYPES.map((t) => <button key={t} type="button" aria-pressed={draft.type === t} className={chipCls(draft.type === t)} onClick={() => toggle('type', t)}>{ORG_TYPE_LABELS[t]}</button>)}</div>
        </fieldset>
        <label className="block"><span className={label}>Country</span>
          <select value={draft.country} onChange={(e) => setDraft((d) => ({ ...d, country: e.target.value }))} className={field}>
            <option value="">Any country</option>
            {COUNTRY_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
      </div>
      <div className="border-t border-neutral-100 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button className="w-full" onClick={() => { onApply(draft); onClose() }}>Show organizations</Button>
      </div>
    </dialog>
  )
}

/** Public directory: organizations approved to publish (list_organizations RPC; RLS and status rules are server-side). */
export function OrganizationsPage() {
  const [params, setParams] = useSearchParams()
  const f = useMemo(() => readOrgFilters(params), [params])
  const page = readOrgPage(params)
  const [sheet, setSheet] = useState(false)
  const apply = (next: OrgFilters, p = 1) => setParams(writeOrgFilters(next, p))
  const reset = () => apply(EMPTY_ORG_FILTERS)

  const q = useQuery({
    queryKey: ['orgs', f, page],
    queryFn: () => listOrganizations({ query: f.q, country: f.country, cause: f.cause || undefined, orgType: f.type || undefined, page, pageSize: ORG_PAGE_SIZE }),
    placeholderData: keepPreviousData,
  })
  // Directory size without filters, for the hero line (one tiny request).
  const all = useQuery({ queryKey: ['orgs', 'total'], queryFn: () => listOrganizations({ pageSize: 1 }), staleTime: 300_000 })
  const rows = useMemo(() => q.data?.rows ?? [], [q.data])
  const photos = useMemo(() => pickCardPhotos(rows.map((o) => ({ id: o.id, cause: o.cause, title: o.name }))), [rows])
  const total = q.data?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / ORG_PAGE_SIZE))
  const chips = orgChips(f, countryLabel)
  const filtered = chips.length > 0

  return (
    <div className="flex min-w-0 flex-col gap-12 lg:gap-16">
      <section aria-labelledby="orgs-h" className="grid items-center gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-12">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-700">Organizations</p>
          <h1 id="orgs-h" className="mt-3 font-display text-[2.15rem] font-bold leading-[1.06] tracking-tight text-forest-900 sm:text-5xl lg:text-[3.4rem]">
            Discover the organizations creating a better tomorrow.
          </h1>
          <p className="mt-4 max-w-2xl text-[16px] leading-relaxed text-ink-700 sm:text-lg">NGOs, charities, community groups and institutions approved to publish opportunities on Worldkin Roster.</p>
          <form role="search" key={params.toString()} className="mt-6 grid gap-2 rounded-2xl border border-neutral-100 bg-white p-2 shadow-[0_1px_2px_rgba(20,26,34,0.04)] focus-within:border-brand-600/50 sm:grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end lg:p-3"
            onSubmit={(e) => {
              e.preventDefault()
              const d = new FormData(e.currentTarget)
              const get = (k: string) => String(d.get(k) ?? '').trim()
              apply(readOrgFilters(new URLSearchParams({ q: get('q'), cause: get('cause') || f.cause, type: get('type') || f.type, country: get('country') || f.country })))
            }}>
            <label className="relative block">
              <span className={`${label} hidden lg:block`}>Search</span>
              <span className="sr-only lg:hidden">Search organizations</span>
              <Icon name="search" size={18} className="pointer-events-none absolute bottom-3 left-3 text-ink-500" />
              <input name="q" type="search" defaultValue={f.q} maxLength={100} placeholder="Name or mission" className={`${field} pl-10`} />
            </label>
            <label className="hidden lg:block"><span className={label}>Cause</span>
              <select name="cause" defaultValue={f.cause} className={field}><option value="">All causes</option>{CAUSES.map((c) => <option key={c} value={c}>{CAUSE_LABELS[c]}</option>)}</select>
            </label>
            <label className="hidden lg:block"><span className={label}>Type</span>
              <select name="type" defaultValue={f.type} className={field}><option value="">All types</option>{ORG_TYPES.map((t) => <option key={t} value={t}>{ORG_TYPE_LABELS[t]}</option>)}</select>
            </label>
            <label className="hidden lg:block"><span className={label}>Country</span>
              <select name="country" defaultValue={f.country} className={field}><option value="">Any country</option>{COUNTRY_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select>
            </label>
            <Button type="submit">Search</Button>
          </form>
          <p className="mt-3 text-sm text-ink-500">
            {all.data ? <><span className="font-semibold text-ink-900">{all.data.total}</span> approved organization{all.data.total === 1 ? '' : 's'} · </> : null}
            Organizations awaiting approval are not listed publicly.
          </p>
        </div>
        <figure aria-hidden className="hidden grid-cols-2 gap-3 lg:grid">
          <img src={CAUSE_PHOTOS.social_welfare.src} alt="" className="col-span-2 aspect-[16/9] w-full rounded-2xl object-cover" />
          <img src={CAUSE_PHOTOS.environment.src} alt="" loading="lazy" className="aspect-[3/2] w-full rounded-2xl object-cover" />
          <img src={CAUSE_PHOTOS.education.src} alt="" loading="lazy" className="aspect-[3/2] w-full rounded-2xl object-cover" />
        </figure>
      </section>

      <section aria-labelledby="cause-h">
        <div className="mb-4 flex items-end justify-between gap-3">
          <h2 id="cause-h" className="font-display text-2xl font-bold text-forest-900 sm:text-3xl">Explore by cause</h2>
          {f.cause && <button type="button" onClick={() => apply({ ...f, cause: '' })} className="min-h-9 text-sm font-semibold text-brand-700 hover:underline">All causes</button>}
        </div>
        <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:mx-0 lg:grid lg:grid-cols-6 lg:overflow-visible lg:px-0 [scrollbar-width:thin]">
          {CAUSES.map((c) => {
            const on = f.cause === c
            return (
              <li key={c} className="w-36 shrink-0 snap-start lg:w-auto">
                <button type="button" aria-pressed={on} onClick={() => apply({ ...f, cause: on ? '' : c })} className="group block w-full text-left">
                  <span className={`relative block overflow-hidden rounded-xl ring-offset-2 transition ${on ? 'ring-2 ring-forest-900' : 'group-hover:ring-2 group-hover:ring-brand-600/40'}`}>
                    <img src={CAUSE_PHOTOS[c].src} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
                    {on && <span className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-forest-900 text-white"><Icon name="check" size={14} /></span>}
                  </span>
                  <span className={`mt-2 block text-sm ${on ? 'font-bold text-forest-900' : 'font-medium text-ink-900'}`}>{CAUSE_LABELS[c]}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </section>

      <section aria-labelledby="dir-h" className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="dir-h" className="font-display text-3xl font-bold text-forest-900 sm:text-4xl">Approved organizations</h2>
            <p className="mt-1 text-sm font-medium text-ink-700" aria-live="polite">
              {q.isPending ? 'Loading organizations…' : q.isError ? '' : total === 0 ? '' : filtered ? `${total} organization${total === 1 ? '' : 's'} match` : `${total} organization${total === 1 ? '' : 's'}`}
            </p>
          </div>
          <button type="button" onClick={() => setSheet(true)} aria-haspopup="dialog" className={buttonClass({ variant: 'secondary', className: 'lg:hidden' })}>
            <Icon name="sliders" size={18} />Filters{countOrgFilters(f) > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-forest-900 px-1.5 text-xs text-white">{countOrgFilters(f)}</span>}
          </button>
        </div>
        {chips.length > 0 && (
          <ul aria-label="Active filters" className="flex flex-wrap items-center gap-2">
            {chips.map((c) => (
              <li key={c.key}><button type="button" onClick={() => apply({ ...f, [c.key]: '' })} aria-label={`Remove filter: ${c.label}`}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-mint-100 px-3 text-sm font-semibold text-forest-900 hover:bg-sage-200">{c.label}<Icon name="x" size={14} /></button></li>
            ))}
            <li><button type="button" onClick={reset} className="min-h-9 px-2 text-sm font-semibold text-brand-700 hover:underline">Clear all</button></li>
          </ul>
        )}

        {q.isPending && <OrgCardSkeletons count={6} />}
        {q.isError && (
          <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6">
            <h3 className="font-display text-xl font-bold text-rose-900">We couldn’t load organizations</h3>
            <p className="mt-1 text-rose-900/80">Check your connection and try again. Your filters are kept.</p>
            <Button variant="danger" className="mt-4" onClick={() => q.refetch()}>Try again</Button>
          </div>
        )}
        {q.data && rows.length === 0 && (
          <div className="rounded-2xl border border-neutral-100 bg-white p-8">
            <h3 className="font-display text-2xl font-bold text-forest-900">{filtered ? 'No organizations match these filters' : 'No approved organizations yet'}</h3>
            <p className="mt-2 text-ink-700">{filtered ? 'Try a different name, or remove a filter. Organizations awaiting approval are not listed publicly.' : 'Organizations appear here once they are approved to publish.'}</p>
            {filtered ? <Button className="mt-5" onClick={reset}>Clear all filters</Button> : <Link to="/signup?as=organization" className={buttonClass({ className: 'mt-5' })}>Register your organization</Link>}
          </div>
        )}
        {rows.length > 0 && (
          <>
            <ul className={`grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3 xl:gap-6 ${q.isPlaceholderData ? 'opacity-60' : ''}`}>
              {rows.map((o) => <li key={o.id}><OrgGridCard o={o} photo={photos.get(o.id)} /></li>)}
              <li className="flex flex-col justify-center rounded-2xl bg-mint-100/80 p-6">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-700">How listing works</p>
                <p className="mt-2 font-display text-xl font-bold text-forest-900">Only approved organizations appear</p>
                <p className="mt-2 text-sm text-forest-900/80">{APPROVAL_MEANING}</p>
              </li>
            </ul>
            {pages > 1 && (
              <nav aria-label="Pagination" className="flex flex-wrap items-center gap-3">
                <Button variant="secondary" disabled={page <= 1} onClick={() => apply(f, page - 1)}>Previous</Button>
                <span className="text-sm text-ink-700">Page {Math.min(page, pages)} of {pages}</span>
                <Button variant="secondary" disabled={page >= pages} onClick={() => apply(f, page + 1)}>Next</Button>
              </nav>
            )}
          </>
        )}
      </section>

      <section aria-labelledby="org-cta-h" className="grid gap-5 rounded-2xl bg-forest-900 p-6 text-white sm:p-10 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
        <div>
          <h2 id="org-cta-h" className="font-display text-2xl font-bold sm:text-3xl">Want to publish opportunities?</h2>
          <p className="mt-2 max-w-2xl text-white/80">Organizations register, get reviewed, then publish shifts, manage seats and confirm attendance.</p>
        </div>
        <Link to="/signup?as=organization" className={buttonClass({ variant: 'inverse', size: 'lg' })}>Register your organization</Link>
      </section>

      <OrgFilterSheet open={sheet} onClose={() => setSheet(false)} f={f} onApply={(n) => apply(n)} />
    </div>
  )
}

/** Public organization profile: identity, about, opportunities, events, feedback, trust and contact. */
export function OrganizationProfilePage() {
  const { slug = '' } = useParams()
  const now = useNow()
  const validSlug = /^[a-z0-9][a-z0-9-]{0,80}$/i.test(slug)
  const org = useQuery({ queryKey: ['org-public', slug], enabled: validSlug, queryFn: () => getOrganizationBySlug(slug), retry: (n, e) => toAppError(e).code !== 'NOT_FOUND' && n < 2 })
  const orgId = org.data?.id
  const opps = useQuery({
    queryKey: ['org-public-opps', orgId], enabled: !!orgId,
    queryFn: async () => (await searchOpportunities({ orgId, pageSize: 50, sort: 'newest' })).rows,
  })
  const fb = useQuery({ queryKey: ['org-feedback', orgId], enabled: !REVIEWS_V2_LIVE && !!orgId, queryFn: () => getOrgFeedback(orgId!) })
  // Public, RLS-filtered shifts of this organization's published opportunities.
  const upcomingEv = useQuery({ queryKey: ['events', 'org', orgId], enabled: !!orgId, queryFn: () => getUpcomingEvents(Date.now(), { orgId, limit: 6 }) })
  const recentEv = useQuery({ queryKey: ['events', 'org-recent', orgId], enabled: !!orgId, queryFn: () => getRecentEvents(Date.now(), { orgId, days: 180, limit: 6 }) })
  const cause = org.data?.cause
  const similar = useQuery({ queryKey: ['orgs', 'similar', cause], enabled: !!cause, queryFn: () => listOrganizations({ cause, pageSize: 5 }) })

  const notFound = !validSlug || (org.isError && toAppError(org.error).code === 'NOT_FOUND')
  if (notFound) {
    return <><PageHeader title="Organization not available" /><EmptyState title="This organization can't be shown">It may not be approved yet, or the link is wrong. <Link className="text-brand-700 underline" to="/organizations">See all organizations</Link></EmptyState></>
  }
  if (org.isPending) return <LoadingState label="Loading organization" />
  if (org.isError) return <ErrorState message={toAppError(org.error).message} onRetry={() => org.refetch()} />
  const o = org.data
  const approved = o.status === 'verified'
  const openCount = opps.data?.length ?? 0
  const name = o.name.replace(/\s*\(Demo\)\s*$/i, '')
  const cover = pickCardPhotos([{ id: o.id, cause: o.cause, title: o.name }]).get(o.id)
  const others = (similar.data?.rows ?? []).filter((x) => x.id !== o.id).slice(0, 4)
  const hasContact = !!(o.website || o.official_email || o.phone)

  const participate = (
    <div className="rounded-2xl border border-neutral-100 bg-white p-5 sm:p-6">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-700">Participate</p>
      <h2 className="mt-1 font-display text-2xl font-bold text-forest-900">Find a way to join</h2>
      <p className="mt-1 text-sm font-semibold text-ink-900">{opps.isPending ? 'Checking opportunities…' : openLong(openCount)}</p>
      {openCount > 0
        ? <a href="#opps-h" className={buttonClass({ size: 'lg', className: 'mt-4 w-full' })}>View opportunities</a>
        : <Link to={`/explore?cause=${o.cause}`} className={buttonClass({ variant: 'secondary', size: 'lg', className: 'mt-4 w-full' })}>Explore {CAUSE_LABELS[o.cause]} opportunities</Link>}
      <p className="mt-3 text-xs text-ink-500">Joining and applying happen on each opportunity, not here.</p>
    </div>
  )

  return (
    <div className="flex min-w-0 flex-col gap-10">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link to="/organizations" className="inline-flex min-h-9 items-center gap-1 font-medium text-brand-700 hover:underline sm:hidden"><Icon name="chevron-right" size={15} className="rotate-180" />Organizations</Link>
        <ol className="hidden items-center gap-1.5 text-ink-500 sm:flex">
          <li><Link className="hover:text-brand-700 hover:underline" to="/organizations">Organizations</Link></li><li aria-hidden>/</li>
          <li aria-current="page" className="truncate text-ink-700">{name}</li>
        </ol>
      </nav>

      <section aria-label="Organization identity" className="-mx-4 -mt-6 overflow-hidden bg-white sm:mx-0 sm:mt-0 sm:rounded-2xl sm:border sm:border-neutral-100">
        <CoverImage url={o.cover_url} cause={o.cause} fallback={cover} className="aspect-[5/2] h-auto sm:aspect-[3/1] lg:aspect-[4/1]" />
        <div className="flex flex-col gap-4 px-4 pb-6 sm:flex-row sm:items-end sm:px-7">
          <div className="-mt-12 w-fit rounded-2xl bg-white p-1.5 shadow-md sm:-mt-14"><OrgLogo name={o.name} url={o.logo_url} size={96} /></div>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-[2rem] font-bold leading-tight tracking-tight text-forest-900 sm:text-4xl">{name}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[15px] text-ink-500">
              <span>{ORG_TYPE_LABELS[o.org_type]}</span><span aria-hidden>·</span><span>{CAUSE_LABELS[o.cause]}</span><span aria-hidden>·</span>
              <span className="inline-flex items-center gap-1"><Icon name="map-pin" size={14} />{o.city ? `${o.city}, ` : ''}{countryName(o.country_code)}</span>
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {approved ? <ApprovalBadges name={o.name} /> : <StatusBadge status={o.status} />}
              {fb.data?.[0] && <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900">★ {fb.data[0].average_rating} from {fb.data[0].total_count} volunteer review{fb.data[0].total_count === 1 ? '' : 's'}</span>}
            </div>
          </div>
          {o.website && <a href={o.website} target="_blank" rel="noreferrer noopener" className={buttonClass({ variant: 'secondary', className: 'self-start sm:self-end' })}>Website<Icon name="external-link" size={14} /><span className="sr-only"> (opens in a new tab)</span></a>}
        </div>
      </section>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-12">
        <div className="flex min-w-0 flex-col gap-10">
          <div className="lg:hidden">{participate}</div>

          <section aria-labelledby="about-h">
            <h2 id="about-h" className="font-display text-2xl font-bold text-forest-900 sm:text-3xl">About the organization</h2>
            {o.description
              ? <><p className="mt-3 whitespace-pre-line text-[16px] leading-relaxed text-ink-700">{o.description}</p><p className="mt-2 text-xs text-ink-500">Written by the organization. Worldkin Roster does not edit or independently verify these claims.</p></>
              : <p className="mt-3 text-ink-500">This organization hasn’t added a description yet.</p>}
            {approved && (
              <div className="mt-5 rounded-xl bg-mint-100 p-4 text-sm text-forest-900">
                <p className="font-semibold">What “approved to publish” means</p>
                <p className="mt-1 text-forest-900/80">{APPROVAL_MEANING}</p>
              </div>
            )}
          </section>

          <section aria-labelledby="opps-h" className="scroll-mt-24">
            <h2 id="opps-h" className="font-display text-2xl font-bold text-forest-900 sm:text-3xl">Open opportunities</h2>
            <div className="mt-4">
              {opps.isPending ? <DiscoverCardSkeletons count={2} /> : opps.isLoadingError ? <ErrorState message={toAppError(opps.error).message} onRetry={() => void opps.refetch()} /> : opps.data && opps.data.length > 0 ? (
                <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2">{opps.data.map((x) => <li key={x.id}><DiscoverCard o={x} now={now} photo={pickCardPhotos([x]).get(x.id)} /></li>)}</ul>
              ) : <p className="rounded-xl border border-neutral-100 bg-white p-5 text-ink-700">No open opportunities right now. New ones appear here when the organization publishes them.</p>}
            </div>
          </section>

          {upcomingEv.data && upcomingEv.data.length > 0 && (
            <section aria-labelledby="ev-h">
              <div className="flex items-end justify-between gap-3">
                <h2 id="ev-h" className="font-display text-2xl font-bold text-forest-900 sm:text-3xl">Upcoming events</h2>
                <Link className="min-h-9 text-sm font-semibold text-brand-700 hover:underline" to="/events">All events</Link>
              </div>
              <ul className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2">{upcomingEv.data.map((e) => <li key={e.id}><EventGridCard e={e} now={now} /></li>)}</ul>
            </section>
          )}

          {recentEv.data && recentEv.data.length > 0 && (
            <section aria-labelledby="past-h">
              <h2 id="past-h" className="font-display text-2xl font-bold text-forest-900 sm:text-3xl">Recent community activities</h2>
              <p className="mt-1 text-sm text-ink-500">Scheduled events from the last 6 months. Attendance is confirmed by the organization.</p>
              <ul className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{recentEv.data.map((e) => <li key={e.id}><EventArchiveTile e={e} now={now} /></li>)}</ul>
            </section>
          )}

          <section aria-labelledby="fb-h">
            <h2 id="fb-h" className="font-display text-2xl font-bold text-forest-900 sm:text-3xl">Volunteer feedback</h2>
            <p className="mt-1 text-sm text-ink-500">Only volunteers whose participation was verified can leave feedback.</p>
            <div className="mt-4">
              {REVIEWS_V2_LIVE ? <OrgRatingSummary orgId={o.id} /> : fb.isPending ? <LoadingState label="Loading feedback" /> : fb.isLoadingError ? <ErrorState message={toAppError(fb.error).message} onRetry={() => void fb.refetch()} /> : fb.data && fb.data.length > 0 ? (
                <ul className="flex flex-col gap-3">
                  {fb.data.map((x) => (
                    <li key={x.feedback_id} className="rounded-xl border border-neutral-100 bg-white p-4">
                      <p className="font-medium" aria-label={`${x.rating} out of 5`}>{'★'.repeat(x.rating)}<span className="text-ink-500">{'★'.repeat(5 - x.rating)}</span></p>
                      {x.comment && <p className="mt-1 text-ink-700">{x.comment}</p>}
                      <p className="mt-1 text-xs text-ink-500">{x.reviewer_first_name} · {x.opportunity_title} · {formatDateTime(x.created_at)}</p>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-ink-700">No feedback yet.</p>}
            </div>
          </section>
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-24 lg:self-start">
          <div className="hidden lg:block">{participate}</div>
          <div className="rounded-2xl border border-neutral-100 bg-white p-5 sm:p-6">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-700">Trust record</p>
            <ul className="mt-2 flex flex-col gap-2 text-sm text-ink-700">
              <li>{approved
                ? <><OrgTrustNote name={o.name} status={o.status} />{o.reviewed_at && !isDemoOrg(o.name) ? <span className="text-ink-500"> Approved on {new Date(o.reviewed_at).toLocaleDateString()}.</span> : null}</>
                : <>Not approved yet. It cannot publish opportunities until approved.</>}</li>
              {RECORDS_V2_LIVE && approved && <PublicChecks orgId={o.id} />}
              {fb.data?.[0] && <li>{fb.data[0].total_count} review{fb.data[0].total_count === 1 ? '' : 's'} from volunteers whose attendance was verified.</li>}
              {recentEv.data && recentEv.data.length > 0 && <li>{recentEv.data.length} public event{recentEv.data.length === 1 ? '' : 's'} held in the last 6 months.</li>}
              <li className="text-ink-500">On Worldkin since {new Date(o.created_at).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}.</li>
            </ul>
          </div>
          <div className="rounded-2xl border border-neutral-100 bg-white p-5 sm:p-6">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-700">Public contact</p>
            {hasContact ? (
              <dl className="mt-2 flex flex-col gap-2 text-sm">
                {o.website && <div><dt className="text-xs text-ink-500">Website</dt><dd><a className="break-all font-medium text-brand-700 underline" href={o.website} target="_blank" rel="noreferrer noopener">{o.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a></dd></div>}
                {o.official_email && <div><dt className="text-xs text-ink-500">Email</dt><dd><a className="break-all font-medium text-brand-700 underline" href={`mailto:${o.official_email}`}>{o.official_email}</a></dd></div>}
                {o.phone && <div><dt className="text-xs text-ink-500">Phone</dt><dd><a className="font-medium text-brand-700 underline" href={`tel:${o.phone.replace(/[^\d+]/g, '')}`}>{o.phone}</a></dd></div>}
              </dl>
            ) : <p className="mt-2 text-sm text-ink-700">Not provided. Contact details appear only when the organization shares them.</p>}
          </div>
          <div className="rounded-2xl bg-mint-100 p-5 text-sm text-forest-900">
            <p className="font-semibold">Concern about this organization?</p>
            <p className="mt-1 text-forest-900/80">Reports go privately to Worldkin administrators, not to the organization.</p>
            <Link className="mt-2 inline-flex min-h-9 items-center font-semibold underline" to={`/me/complaints?org=${o.id}`}>Report privately</Link>
            {SAFETY_V2_LIVE && <OrgOfferBlock orgId={o.id} />}
          </div>
          {others.length > 0 && (
            <section aria-labelledby="similar-h">
              <h2 id="similar-h" className="mb-3 mt-2 text-sm font-semibold uppercase tracking-[0.08em] text-ink-500">More in {CAUSE_LABELS[o.cause]}</h2>
              <ul className="flex flex-col gap-2">{others.map((x) => <li key={x.id}><OrgCompactCard o={x} /></li>)}</ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}
