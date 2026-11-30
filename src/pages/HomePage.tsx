import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Icon } from '../components/Icon'
import { useAuth } from '../auth/AuthProvider'
import { CAUSE_LABELS, MODE_LABELS } from '../lib/format'
import { COUNTRY_OPTIONS } from '../lib/geo'
import { ORG_TYPE_LABELS, getPlatformStats, listOrganizations, searchOpportunities, type OrgCard } from '../lib/platform'
import { TRUST_V2_LIVE } from '../lib/trust'
import { useNow } from '../lib/useNow'
import { CardSkeletons, CompensationBadge, OpportunityCardView } from '../components/cards'
import { EmptyState } from '../components/ui'
import { OpportunityCarousel } from '../components/OpportunityCarousel'
import { OrgTrustBadge } from '../components/OrgTrustBadge'
import { eventTitle, getUpcomingEvents, type PublicEvent } from '../lib/events'

export function HomePage() {
  const { session } = useAuth()
  const now = useNow()
  const stats = useQuery({ queryKey: ['platform-stats'], queryFn: getPlatformStats, staleTime: 60_000 })
  const recent = useQuery({ queryKey: ['home', 'recent'], queryFn: () => searchOpportunities({ sort: 'newest', pageSize: 6 }) })
  const closing = useQuery({ queryKey: ['home', 'closing'], queryFn: () => searchOpportunities({ sort: 'closing', pageSize: 3 }) })
  const orgs = useQuery({ queryKey: ['home', 'orgs'], queryFn: () => listOrganizations({ pageSize: 6 }) })
  const events = useQuery({ queryKey: ['home', 'events'], queryFn: () => getUpcomingEvents(Date.now(), { days: 30, limit: 4 }) })

  return (
    <div className="flex flex-col gap-16 py-4 sm:gap-20 sm:py-10">
      <section aria-labelledby="hero-h" className="overflow-hidden rounded-[28px] bg-forest-900 text-white lg:grid lg:min-h-[540px] lg:grid-cols-[1.05fr_0.95fr]">
        <div className="flex flex-col justify-center gap-6 px-6 py-10 sm:px-10 lg:px-14 lg:py-16">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-sage-200">Volunteering · internships · community programmes</p>
          <h1 id="hero-h" className="text-5xl font-bold leading-[1.05] tracking-tight sm:text-6xl">Everyone is kin.</h1>
          <p className="max-w-xl text-lg leading-relaxed text-sage-200">
            Find meaningful opportunities with approved organizations — voluntary, stipend-based and paid — take part, and build a
            record of experience the organization itself confirms.
          </p>
          <HeroSearch />
          <div className="flex flex-wrap gap-3">
            <Link to={session ? '/explore' : '/signup?as=volunteer'} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-white px-4 text-[15px] font-semibold text-forest-900 hover:bg-brand-50">
              <Icon name="user" size={18} />{session ? 'Find an opportunity' : 'Join as a volunteer'}
            </Link>
            <Link to={session ? '/orgs/new' : '/signup?as=organization'} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/35 px-4 text-[15px] font-semibold text-white hover:bg-white/10">
              <Icon name="building" size={18} />Register an organization
            </Link>
          </div>
        </div>
        <div className="relative min-h-64 bg-brand-800 lg:min-h-0">
          {/* Decorative community photo (Unsplash, free licence); hidden if it cannot load. */}
          <img src="https://images.unsplash.com/photo-1559027615-cd4628902d4a?auto=format&fit=crop&w=1200&q=70" alt=""
            loading="eager" className="absolute inset-0 h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none' }} />
          <span className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 shadow">
            <Icon name="check-circle" size={15} />Organizations are approved before publishing
          </span>
        </div>
      </section>

      <section aria-labelledby="stats-h">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <h2 id="stats-h" className="text-2xl font-bold tracking-tight">Impact so far</h2>
          <p className="text-xs text-ink-500">{TRUST_V2_LIVE ? 'Live counts from the platform database' : 'Live counts from the platform database, including test and demo records'}{stats.data ? ` · ${Number(stats.data.verified_hours).toLocaleString()} verified volunteer hours` : ''}</p>
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {([
            ['Volunteers', stats.data?.volunteers, 'users', 'registered'],
            ['Approved organizations', stats.data?.verified_organizations, 'check-circle', 'approved before publishing'],
            ['Active opportunities', stats.data?.active_opportunities, 'briefcase', 'open now'],
            ['Completed events', stats.data?.completed_events, 'check-circle', 'finished shifts'],
            ['Countries', stats.data?.countries, 'globe', 'with listings'],
            ['Cities', stats.data?.cities, 'map-pin', 'with listings'],
          ] as const).map(([label, value, icon, caption]) => (
            <div key={label} className="flex flex-col rounded-xl border border-neutral-100 bg-white p-4 shadow-[0_1px_2px_rgba(20,26,34,0.04)]">
              <dt className="flex items-center gap-2 text-[13px] font-medium text-ink-700"><Icon name={icon} size={16} className="text-brand-700" />{label}</dt>
              <dd className="mt-2 font-display text-3xl font-bold tabular-nums text-ink-900">{stats.isPending ? '…' : stats.isError ? '—' : Number(value ?? 0).toLocaleString()}</dd>
              <dd className="text-xs text-ink-500">{caption}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Each statement below is enforced by the database (verification gate, row-locked seats, organization-confirmed attendance). */}
      <section aria-labelledby="why-h">
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-brand-700">Why Worldkin</p>
        <h2 id="why-h" className="mt-1 text-2xl font-bold tracking-tight">A connected journey, not just a listings board</h2>
        <div className="mt-5 grid gap-4 md:grid-cols-3">
          {([
            ['check-circle', 'Approved organizations', 'An organization needs approval before it can publish. Approval does not confirm registration or safeguarding.'],
            ['users', 'Fair, capacity-safe selection', 'Seats can never be overbooked; waitlists are first-come and transparent.'],
            ['award', 'Experience you can prove', 'Hours are confirmed by organization staff — never self-reported — and collect in your passport.'],
          ] as const).map(([icon, title, text]) => (
            <div key={title} className="rounded-xl border border-neutral-100 bg-white p-6 shadow-[0_1px_2px_rgba(20,26,34,0.04)]">
              <span aria-hidden className="grid h-11 w-11 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon name={icon} /></span>
              <h3 className="mt-4 text-lg font-bold text-ink-900">{title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-700">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <OpportunityCarousel />

      {/* Upcoming events (left) and approved organizations (right) — reference layout. Real data only. */}
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:gap-8">
        <section aria-labelledby="events-h" className="min-w-0">
          <div className="mb-4 flex items-end justify-between gap-3">
            <h2 id="events-h" className="text-2xl font-semibold tracking-tight sm:text-[28px]">Upcoming events</h2>
            <Link to="/events" className="text-sm font-medium text-brand-700 underline underline-offset-4">All events</Link>
          </div>
          {events.isPending ? <CardSkeletons count={2} /> : events.isError ? <EmptyState title="Events could not be loaded" /> : events.data.length === 0 ? (
            <EmptyState title="No events in the next 30 days" />
          ) : (
            <ul className="flex flex-col gap-3">{events.data.map((e) => <HomeEventRow key={e.id} e={e} now={now} />)}</ul>
          )}
        </section>
        <section aria-labelledby="orgs-h" className="min-w-0">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
            <h2 id="orgs-h" className="text-2xl font-semibold tracking-tight sm:text-[28px]">Approved organizations</h2>
            <Link to="/organizations" className="whitespace-nowrap text-sm font-medium text-brand-700 underline underline-offset-4 lg:hidden">All organizations</Link>
          </div>
          {orgs.isPending ? <CardSkeletons count={2} /> : orgs.isError ? <EmptyState title="Organizations could not be loaded" /> : orgs.data.rows.length === 0 ? (
            <EmptyState title="No approved organizations yet" />
          ) : (
            <ul className="grid gap-3 md:grid-cols-2 lg:grid-cols-1">{orgs.data.rows.slice(0, 3).map((o) => <li key={o.id}><HomeOrgCard o={o} /></li>)}</ul>
          )}
        </section>
      </div>

      <Listing id="closing" title="Closing soon" more="/explore?sort=closing" q={closing} now={now} empty="Nothing closing soon." />
      <Listing id="recent" title="Recently published" more="/explore?sort=newest" q={recent} now={now} empty="No opportunities published yet." />

      <section aria-labelledby="browse-h">
        <h2 id="browse-h" className="text-2xl font-semibold tracking-tight">Browse by cause</h2>
        <ul className="mt-4 flex flex-wrap gap-2">
          {FEATURED_CAUSES.map((c) => (
            <li key={c}>
              <Link to={`/explore?cause=${c}`} className="inline-block rounded-full border border-black/15 bg-white px-3.5 py-1.5 text-sm hover:border-brand-600 hover:text-brand-800">{CAUSE_LABELS[c]}</Link>
            </li>
          ))}
          <li><Link to="/explore?mode=remote" className="inline-block rounded-full bg-brand-50 px-3.5 py-1.5 text-sm font-medium text-brand-800 hover:bg-brand-100">Remote only</Link></li>
        </ul>
      </section>

      {/* Two concept cards (prototype A01). No payments and no alerts are implemented — both buttons go to existing pages. */}
      <section aria-label="Support and emergency (concepts)" className="grid gap-5 md:grid-cols-2 md:gap-6">
        <div className="flex flex-col gap-3 rounded-2xl border border-[#f1d9c7] bg-[#fbeee4] p-6 text-ink-900 sm:p-7">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-white/70 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-terracotta-700">
            <span aria-hidden>✳</span>Concept · No payments in this release
          </span>
          <h2 className="font-display text-2xl font-bold tracking-tight sm:text-[28px]">Support a cause</h2>
          <p className="text-[15px] leading-relaxed text-ink-700">Organizations will be able to link to their own official donation pages. Worldkin will never take card details or show unverified totals.</p>
          <div className="mt-auto pt-2">
            <Link to="/organizations" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-terracotta-700 px-5 text-[15px] font-semibold text-white hover:bg-[#8f4517]">
              <Icon name="heart" size={18} />Find organizations to support
            </Link>
          </div>
        </div>
        <div className="flex flex-col gap-3 rounded-2xl bg-forest-900 p-6 text-white sm:p-7">
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#f3c7a8]">
            <span aria-hidden>✳</span>Future module
          </span>
          <h2 className="font-display text-2xl font-bold tracking-tight text-white sm:text-[28px]">Emergency volunteer network</h2>
          <p className="text-[15px] leading-relaxed text-sage-200">Opt in to be alerted when approved organizations need nearby help. Not an emergency service — always call local emergency numbers first.</p>
          <div className="mt-auto pt-2">
            <Link to="/emergency" className="inline-flex min-h-11 items-center rounded-lg bg-white px-5 text-[15px] font-semibold text-forest-900 hover:bg-sage-200">
              Learn how it would work
            </Link>
          </div>
        </div>
      </section>
    </div>
  )
}

function Listing({ id, title, more, q, now, empty }: {
  id: string; title: string; more: string; now: number; empty: string
  q: { isPending: boolean; isError: boolean; data?: Awaited<ReturnType<typeof searchOpportunities>> }
}) {
  return (
    <section aria-labelledby={`${id}-h`}>
      <div className="mb-4 flex items-end justify-between gap-3">
        <h2 id={`${id}-h`} className="text-2xl font-semibold tracking-tight">{title}</h2>
        <Link to={more} className="text-sm text-brand-700 underline">See all</Link>
      </div>
      {q.isPending ? <CardSkeletons /> : q.isError || !q.data ? <EmptyState title="Opportunities could not be loaded" /> : q.data.rows.length === 0 ? (
        <EmptyState title={empty} />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{q.data.rows.map((o) => <li key={o.id}><OpportunityCardView o={o} now={now} /></li>)}</ul>
      )}
    </section>
  )
}

const FEATURED_CAUSES = ['food_security', 'disaster_response', 'refugee_support', 'education', 'health', 'climate', 'environment', 'community_development'] as const

/** Hero search: hands the words, country and city to Explore's existing filters (q, country, city). */
function HeroSearch() {
  const navigate = useNavigate()
  const [q, setQ] = useState(''), [place, setPlace] = useState(''), [country, setCountry] = useState('')
  function onSubmit(e: FormEvent) {
    e.preventDefault()
    const p = new URLSearchParams()
    if (q.trim()) p.set('q', q.trim())
    if (country) p.set('country', country)
    if (place.trim()) p.set('city', place.trim())
    navigate('/explore' + (p.size ? '?' + p.toString() : ''))
  }
  return (
    <form role="search" onSubmit={onSubmit} className="grid max-w-2xl grid-cols-2 gap-1 rounded-2xl bg-white p-2 shadow-lg sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
      <label className="col-span-2 flex min-w-0 items-center gap-2 px-3 text-ink-500"><Icon name="search" size={18} />
        <input aria-label="What would you like to do?" value={q} onChange={(e) => setQ(e.currentTarget.value)} placeholder="Teaching, food relief, climate…" className="min-h-12 w-full min-w-0 bg-transparent text-[15px] text-ink-900 outline-none placeholder:text-ink-500/70" /></label>
      <label className="order-3 flex min-w-0 items-center gap-2 border-t border-black/5 px-3 text-ink-500"><Icon name="globe" size={18} />
        <select aria-label="Country (optional)" value={country} onChange={(e) => setCountry(e.currentTarget.value)} className="min-h-11 w-full min-w-0 bg-transparent text-[15px] text-ink-900 outline-none">
          <option value="">Country</option>
          {COUNTRY_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select></label>
      <label className="order-4 flex min-w-0 items-center gap-2 border-l border-t border-black/5 px-3 text-ink-500 sm:col-span-2"><Icon name="map-pin" size={18} />
        <input aria-label="City" value={place} onChange={(e) => setPlace(e.currentTarget.value)} placeholder="City" className="min-h-11 w-full min-w-0 bg-transparent text-[15px] text-ink-900 outline-none placeholder:text-ink-500/70" /></label>
      <button className="order-5 col-span-2 min-h-11 whitespace-nowrap rounded-lg bg-brand-700 px-5 sm:order-2 sm:col-span-1 text-[15px] font-semibold text-white hover:bg-brand-800">Find opportunities</button>
    </form>
  )
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' })

/** Image that falls back to `fallback` when the URL is missing or fails to load (no broken-image icons). */
function SafeImage({ url, alt, className, fallback }: { url: string | null | undefined; alt: string; className: string; fallback: React.ReactNode }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (!url || failed === url) return <>{fallback}</>
  return <img src={url} alt={alt} loading="lazy" decoding="async" className={className} onError={() => setFailed(url)} />
}

/** Event row: the opportunity's banner when one exists (wk13), otherwise the date / LIVE NOW tile. */
function HomeEventRow({ e, now }: { e: PublicEvent; now: number }) {
  const o = e.opportunities!
  const live = new Date(e.starts_at).getTime() <= now && now < new Date(e.ends_at).getTime()
  const where = o.mode === 'remote' ? 'Online' : [o.city, o.country_code].filter(Boolean).join(', ') || MODE_LABELS[o.mode]
  const tile = (
    <span className={`grid h-14 w-[84px] shrink-0 place-items-center rounded-[10px] px-2 text-center text-[13px] font-bold ${live ? 'bg-emerald-50 text-emerald-800' : 'bg-brand-50 text-brand-800'}`}>
      {live ? 'LIVE NOW' : dayFmt.format(new Date(e.starts_at))}
    </span>
  )
  return (
    <li>
      <Link to={`/events/${e.id}`} className="flex items-center gap-4 rounded-xl border border-neutral-100 bg-white p-4 shadow-[0_1px_2px_rgba(20,26,34,0.04)] transition-colors hover:border-brand-600 sm:px-5">
        <span className="relative shrink-0">
          <SafeImage url={o.banner_url} alt="" className="h-14 w-[84px] rounded-[10px] object-cover" fallback={tile} />
          {o.banner_url && live && <span className="absolute left-1 top-1 rounded bg-emerald-700 px-1 text-[10px] font-bold text-white">LIVE</span>}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="font-semibold text-ink-900 sm:text-[17px]">{eventTitle(e)}</span>
          <span className="text-[13px] text-ink-500">
            {o.organizations?.name}{' '}<OrgTrustBadge name={o.organizations?.name} status={o.organizations?.status} compact />{' · '}{where}{' · '}{o.banner_url && !live ? `${dayFmt.format(new Date(e.starts_at))} ` : ''}{timeFmt.format(new Date(e.starts_at))}–{timeFmt.format(new Date(e.ends_at))}
          </span>
          <span className="sm:hidden"><CompensationBadge type={o.compensation_type} /></span>
        </span>
        <span className="hidden shrink-0 sm:inline-flex"><CompensationBadge type={o.compensation_type} /></span>
        <Icon name="chevron-right" size={18} className="shrink-0 text-ink-700" />
      </Link>
    </li>
  )
}

/** Organization card: uploaded logo (or initials), type · cause · city, trust label, open opportunities, genuine reviews only. */
function HomeOrgCard({ o }: { o: OrgCard }) {
  const initials = o.name.replace(/\(.*?\)/g, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('')
  return (
    <article className="flex h-full gap-4 rounded-xl border border-neutral-100 bg-white p-5 shadow-[0_1px_2px_rgba(20,26,34,0.04)]">
      <SafeImage url={o.logo_url} alt="" className="h-16 w-16 shrink-0 rounded-xl border border-neutral-100 object-contain p-1"
        fallback={<span aria-hidden className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-brand-50 font-display text-xl font-bold text-brand-800">{initials}</span>} />
      <div className="min-w-0">
        <h3 className="font-semibold leading-snug text-ink-900 sm:text-[17px]"><Link className="hover:text-brand-700 hover:underline" to={`/organizations/${o.slug}`}>{o.name}</Link></h3>
        <p className="mt-0.5 text-[13px] text-ink-500">{ORG_TYPE_LABELS[o.org_type]} · {CAUSE_LABELS[o.cause]}{o.city ? ` · ${o.city}` : ''}</p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[13px]">
          <OrgTrustBadge name={o.name} status="verified" />
          <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 font-semibold text-ink-700">{o.published_opportunities} open opportunit{o.published_opportunities === 1 ? 'y' : 'ies'}</span>
        </div>
        {o.review_count > 0 && o.average_rating != null && (
          <p className="mt-2"><span className="inline-flex rounded-full bg-amber-50 px-2.5 py-0.5 text-[13px] font-semibold text-amber-900">★ {o.average_rating} · {o.review_count} verified review{o.review_count === 1 ? '' : 's'}</span></p>
        )}
      </div>
    </article>
  )
}
