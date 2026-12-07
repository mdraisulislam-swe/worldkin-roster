import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { Icon } from '../components/Icon'
import { useAuth } from '../auth/AuthProvider'
import { CAUSE_LABELS } from '../lib/format'
import { COUNTRY_OPTIONS } from '../lib/geo'
import { getPlatformStats } from '../lib/platform'
import { TRUST_V2_LIVE } from '../lib/trust'
import { DONOR_NETWORK_LIVE } from '../lib/donorNetwork'
import { useNow } from '../lib/useNow'
import { categoryOf } from '../lib/categories'
import { CardSkeletons } from '../components/cards'
import { FeaturedVideo } from '../components/FeaturedVideo'
import { PartnerMarquee } from '../components/PartnerMarquee'
import { EmptyState, ErrorState, buttonClass } from '../components/ui'
import { toAppError } from '../lib/errors'
import { OpportunityCarousel } from '../components/OpportunityCarousel'
import { HeroGlobe } from '../components/globe/HomeGlobeSection'
import { getUpcomingEvents } from '../lib/events'
import { demoEvents } from '../lib/previewDemo'
import { ContactSection, EventsCarousel, FaqSection, HowItWorks, ImpactStats, StoriesSection, WhyChooseSection } from '../components/home/HomeSections'

export function HomePage() {
  const { session } = useAuth()
  const now = useNow()
  const stats = useQuery({ queryKey: ['platform-stats'], queryFn: getPlatformStats, staleTime: 60_000 })
  const events = useQuery({ queryKey: ['home', 'events'], queryFn: async () => {
    const rows = await getUpcomingEvents(Date.now(), { days: 30, limit: 8 })
    // Preview builds only (staging project): labelled demo events when none exist. Production: real rows only.
    return __WK_PREVIEW_DEMO__ && rows.length === 0 ? demoEvents() : rows
  } })

  const visibleEvents = (events.data ?? []).filter((e) => Boolean(e.opportunities))
  const s = stats.data

  return (
    <>
      {/* Hero: typographic left column (promise, role CTAs, search) and a slowly turning realistic Earth on the right
          (transparent, no panel). Primary CTAs adapt to visitor vs signed-in state. */}
      <section aria-labelledby="hero-h" className="border-b border-line bg-[linear-gradient(180deg,var(--color-mint-100)_0%,var(--color-surface)_78%)]">
        <div className="wk-wrap grid items-center gap-10 py-10 sm:py-14 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-12 lg:py-14 xl:gap-16">
          <div className="flex min-w-0 flex-col gap-5 sm:gap-6">
            <p className="wk-eyebrow inline-flex w-fit items-center gap-2 text-brand-700">
              <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-natural-500" />
              Volunteering · internships · community programmes
            </p>
            <h1 id="hero-h" className="text-hero font-extrabold tracking-tight text-forest-900">Everyone is kin.</h1>
            <p className="max-w-xl text-lead text-ink-700">
              Find meaningful work with approved organizations — voluntary, stipend-based and paid — take part, and build a record of
              experience the organization itself confirms.
            </p>
            <div className="flex flex-wrap gap-3">
              {session ? (
                <>
                  <Link to="/dashboard" className={HERO_PRIMARY}><Icon name="user" size={18} />Open my workspace</Link>
                  <Link to="/explore" className={HERO_SECONDARY}><Icon name="search" size={18} />Browse opportunities</Link>
                </>
              ) : (
                <>
                  <Link to="/signup?as=volunteer" className={HERO_PRIMARY}><Icon name="user" size={18} />Join as a volunteer</Link>
                  <Link to="/signup?as=organization" className={HERO_SECONDARY}><Icon name="building" size={18} />Register an organization</Link>
                </>
              )}
            </div>
            <HeroSearch />
            <ul className="flex flex-wrap gap-x-4 gap-y-2 text-[13px] font-medium text-ink-700">
              {['Organizations approved before publishing', 'Seats never overbooked', 'Hours confirmed by staff'].map((t) => (
                <li key={t} className="inline-flex items-center gap-1.5"><Icon name="check-circle" size={16} className="shrink-0 text-natural-500" />{t}</li>
              ))}
            </ul>
          </div>
          <HeroGlobe />
        </div>
      </section>

      {/* Four live counts; they count up once when first seen. The globe now lives in the hero, so it is not repeated here. */}
      <ImpactStats stats={s} pending={stats.isPending} error={stats.isError}
        note={TRUST_V2_LIVE ? 'Live counts from the platform database' : 'Live counts from the platform database, including test and demo records'} />

      <div className="wk-wrap pb-16 sm:pb-24"><OpportunityCarousel /></div>

      {/* Browse by cause: Section 2 directly below Hero, linking to filtered Explore and Map discovery. */}
      <section aria-labelledby="browse-h" className="border-y border-line bg-white py-12 sm:py-16">
        <div className="wk-wrap">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 id="browse-h" className="text-title font-bold tracking-tight text-forest-900">Browse by cause</h2>
              <p className="mt-2 max-w-md text-ink-700">Start from what matters to you.</p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Link to="/map" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-[14px] font-semibold text-forest-900 transition duration-150 ease-out hover:border-brand-600 hover:bg-white hover:text-brand-700 hover:shadow-card max-sm:flex-1">
                <Icon name="map" size={17} />Explore on map
              </Link>
              <Link to="/explore?mode=remote" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-[14px] font-semibold text-brand-700 transition duration-150 ease-out hover:border-brand-600 hover:bg-brand-50 hover:shadow-card max-sm:flex-1">
                <Icon name="globe" size={17} />Remote only
              </Link>
            </div>
          </div>
          <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURED_CAUSES.map((c) => {
              const cat = categoryOf(c)
              return (
                <li key={c}>
                  <Link
                    to={`/explore?cause=${c}`}
                    className="group flex min-h-16 items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3.5 shadow-card transition duration-200 ease-out hover:-translate-y-0.5 hover:border-brand-600/60 hover:bg-white hover:shadow-lift"
                  >
                    <span className="flex min-w-0 items-center gap-3.5">
                      <span
                        className="grid h-11 w-11 shrink-0 place-items-center rounded-xl ring-1 ring-black/5 transition-transform duration-200 ease-out group-hover:scale-105"
                        style={{ backgroundColor: cat.bg, color: cat.ink }}
                      >
                        <Icon name={cat.icon} size={20} />
                      </span>
                      <span className="font-display text-[16px] font-bold leading-snug text-forest-900 transition-colors duration-150 group-hover:text-brand-700">
                        {CAUSE_LABELS[c]}
                      </span>
                    </span>
                    <Icon name="chevron-right" size={18} className="shrink-0 text-ink-500 transition duration-200 ease-out group-hover:translate-x-1 group-hover:text-brand-700" />
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      </section>

      {/* Confirmed partners only; hidden while there are none or PARTNERS_V2_LIVE is off. */}
      <PartnerMarquee />

      {/* How it works: volunteer / organization journeys; steps light up in turn. Each statement is enforced by the database. */}
      <HowItWorks />

      <FeaturedVideo />

      {/* Upcoming events: two horizontal cards at a time, one-card steps. Real data only. */}
      <section aria-labelledby="events-h" className="wk-wrap pt-16 sm:pt-24">
        <SectionHead id="events-h" title="Upcoming events" to="/events" more="View all events" />
        {events.isPending ? <CardSkeletons count={2} /> : events.isError ? <ErrorState title="Events could not be loaded" message={toAppError(events.error).message} onRetry={() => void events.refetch()} /> : visibleEvents.length === 0 ? (
          <EmptyState title="No events in the next 30 days" />
        ) : <EventsCarousel events={visibleEvents} now={now} />}
      </section>

      <StoriesSection />

      <WhyChooseSection />

      {/* Three concept cards. No payments, blood matching or alerts are implemented: links go to existing pages, and the blood card has none. */}
      <section aria-labelledby="community-h" className="wk-wrap py-16 sm:py-24">
        <div className="mb-8 max-w-2xl sm:mb-10">
          <h2 id="community-h" className="text-title font-bold tracking-tight text-forest-900">More ways to stand by a community</h2>
          <p className="mt-3 text-[17px] leading-relaxed text-ink-700">{DONOR_NETWORK_LIVE ? 'You can browse organizations and the blood network today. The volunteer network and donations are ideas for the future.' : 'You can browse organizations today. The rest are ideas for the future, not working services yet.'}</p>
        </div>
        <ul className="grid gap-5 md:grid-cols-2 lg:grid-cols-3 xl:gap-6">
          <ConceptCard art="blood" status={DONOR_NETWORK_LIVE ? 'Voluntary and private' : 'Future concept'} title="Emergency blood needs"
            text={DONOR_NETWORK_LIVE ? 'Voluntary donors and verified blood requests, kept private. This is not a medical service. In an emergency, contact a hospital or licensed blood bank.' : 'Our vision: help communities notice urgent blood needs and know where to turn. This is not a medical service. In an emergency, contact a hospital or licensed blood bank.'}
            action={DONOR_NETWORK_LIVE ? { to: '/blood-donor', label: 'Explore blood network' } : undefined} />
          <ConceptCard art="network" status="Future module" title="Emergency volunteer network"
            text="A future way to opt in and be alerted when approved organizations need nearby help. Not an emergency service — always call local emergency numbers first."
            action={{ to: '/emergency', label: 'Learn how it would work' }} />
          <ConceptCard art="support" status="Concept · No payments in this release" title="Support a cause"
            text="Find organizations whose work you believe in. They will be able to link to their own official donation pages. Worldkin will never take card details or show unverified totals."
            action={{ to: '/organizations', label: 'Find organizations to support' }} />
        </ul>
      </section>

      <FaqSection />

      <ContactSection />

      {/* Closing call to action: one decision, matched to the visitor's state. */}
      <section aria-labelledby="cta-h" className="wk-wrap pb-14 sm:pb-20 lg:pb-24">
        <div className="flex flex-col gap-6 rounded-panel bg-forest-900 px-6 py-10 text-white sm:px-10 sm:py-12 lg:flex-row lg:items-center lg:justify-between lg:px-14">
          <div className="max-w-2xl">
            <h2 id="cta-h" className="text-title font-bold tracking-tight">{session ? 'Pick up where you left off' : 'Ready to stand with your community?'}</h2>
            <p className="mt-3 text-lead text-mint-100/85">{session ? 'Your shifts, applications and confirmed hours are in your workspace.' : 'Create a volunteer account, or register your organization — an administrator reviews it before it can publish.'}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            {session ? (
              <Link to="/explore" className={CTA_INVERSE}>Find your next opportunity<Icon name="chevron-right" size={17} /></Link>
            ) : (
              <>
                <Link to="/signup?as=volunteer" className={CTA_INVERSE}>Join as a volunteer</Link>
                <Link to="/signup?as=organization" className={CTA_OUTLINE_ON_DARK}>Register an organization</Link>
              </>
            )}
          </div>
        </div>
      </section>
    </>
  )
}

function SectionHead({ id, title, to, more }: { id: string; title: string; to: string; more: string }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-3">
      <h2 id={id} className="text-title font-bold tracking-tight">{title}</h2>
      <Link to={to} className="inline-flex min-h-9 items-center whitespace-nowrap text-[15px] font-semibold text-brand-700 underline underline-offset-4">{more}</Link>
    </div>
  )
}

const CONCEPT = {
  blood: { card: `border-[#efd3cf] bg-[#fcf0ee] ${DONOR_NETWORK_LIVE ? 'hover:border-[#b4514c]/50' : ''}`, art: 'text-[#b4514c]', ring: 'ring-[#efd3cf]', chip: 'bg-white text-[#8f3330]', ink: 'text-[#8f3330]', link: 'text-[#8f3330] hover:text-[#6f2422]' },
  network: { card: 'border-[#efdfae] bg-[#fdf6e3] hover:border-[#b98a1e]/50', art: 'text-[#a8780f]', ring: 'ring-[#efdfae]', chip: 'bg-white text-[#7a5300]', ink: 'text-[#7a5300]', link: 'text-[#7a5300] hover:text-[#5c3f00]' },
  support: { card: 'border-line bg-white hover:border-terracotta-500/50', art: 'text-terracotta-500', ring: 'ring-line', chip: 'bg-sand-100 text-terracotta-700', ink: 'text-terracotta-700', link: 'text-terracotta-700 hover:text-[#8f4517]' },
} as const

/** Centred illustration at the head of a concept card: soft line artwork around a white icon disc. Decorative. */
function ConceptArt({ kind }: { kind: keyof typeof CONCEPT }) {
  return (
    <svg viewBox="0 0 320 170" aria-hidden className="h-40 w-full sm:h-44" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {kind === 'blood' && <g>
        <circle cx="160" cy="85" r="58" opacity=".28" /><circle cx="160" cy="85" r="74" opacity=".18" /><circle cx="160" cy="85" r="82" opacity=".1" strokeDasharray="2 6" />
      </g>}
      {kind === 'network' && <g>
        <g opacity=".42"><path d="M160 85 72 42M160 85 58 128M160 85l88-43M160 85l102 43M72 42 58 128M248 42l14 86" /></g>
        <g fill="#fff"><circle cx="72" cy="42" r="11" /><circle cx="58" cy="128" r="11" /><circle cx="248" cy="42" r="11" /><circle cx="262" cy="128" r="11" /></g>
        <g fill="currentColor" stroke="none"><circle cx="72" cy="42" r="3.5" /><circle cx="58" cy="128" r="3.5" /><circle cx="248" cy="42" r="3.5" /><circle cx="262" cy="128" r="3.5" /></g>
      </g>}
      {kind === 'support' && <g>
        <g opacity=".4"><circle cx="112" cy="85" r="44" /><circle cx="208" cy="85" r="44" /></g>
        <g opacity=".2"><circle cx="76" cy="85" r="44" /><circle cx="244" cy="85" r="44" /></g>
      </g>}
      <circle cx="160" cy="85" r="42" fill="#fff" strokeOpacity=".25" />
      <g strokeWidth="2.25">
        {kind === 'blood' && <><path d="M160 60c10.5 13.500 18 23 18 32.500a18 18 0 0 1-36 0c0-9.500 7.500-19 18-32.500Z" /><path opacity=".6" d="M151 93a9 9 0 0 0 7 8.500" /></>}
        {kind === 'network' && <><circle cx="154" cy="76" r="8.500" /><path d="M138.500 103v-2.500a11 11 0 0 1 11-11h9a11 11 0 0 1 11 11V103M168 68a8.500 8.500 0 0 1 0 16M181.500 103v-2.500a11 11 0 0 0-7.500-10.300" /></>}
        {kind === 'support' && <><path d="M160 98c-11-7.500-18-14-18-22.500a9.500 9.500 0 0 1 18-4.500 9.500 9.500 0 0 1 18 4.500c0 8.500-7 15-18 22.500Z" /><path opacity=".6" d="M136 104c8 5 16 7 24 7s16-2 24-7" /></>}
      </g>
    </svg>
  )
}

function ConceptCard({ art, status, title, text, action }: { art: keyof typeof CONCEPT; status: string; title: string; text: string; action?: { to: string; label: string } }) {
  const t = CONCEPT[art]
  return (
    <li className={`flex h-full flex-col overflow-hidden rounded-[24px] border shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-lift focus-within:shadow-lift motion-reduce:hover:translate-y-0 ${t.card}`}>
      <div className={`flex justify-center px-6 pt-6 ${t.art}`}><ConceptArt kind={art} /></div>
      <div className="flex flex-1 flex-col items-start px-7 pb-6 pt-2 xl:px-8">
        <span className={`rounded-full px-3 py-1 text-[12.5px] font-semibold leading-5 ring-1 ${t.chip} ${t.ring}`}>{status}</span>
        <h3 className="mt-4 font-display text-[24px] font-extrabold leading-tight tracking-tight text-ink-900">{title}</h3>
        <p className="mb-6 mt-3 text-pretty text-[15.5px] leading-[1.65] text-ink-700">{text}</p>
        <div className="mt-auto w-full border-t border-forest-900/10 pt-3">
          {action
            ? <Link to={action.to} className={`group inline-flex min-h-11 items-center gap-2 rounded-lg text-[15px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 ${t.link}`}>{action.label}<Icon name="chevron-right" size={18} className="transition-transform group-hover:translate-x-1" /></Link>
            : <p className={`flex min-h-11 items-center text-[15px] font-medium ${t.ink}`}>Not available yet</p>}
        </div>
      </div>
    </li>
  )
}

const FEATURED_CAUSES = ['food_security', 'disaster_response', 'refugee_support', 'education', 'health', 'climate', 'environment', 'community_development'] as const

const HERO_PRIMARY = buttonClass({ size: 'lg', className: 'max-sm:w-full' })
const CTA_INVERSE = buttonClass({ variant: 'inverse', size: 'lg', className: 'max-sm:w-full' })
const CTA_OUTLINE_ON_DARK = buttonClass({ variant: 'inverse-outline', size: 'lg', className: 'max-sm:w-full' })
const HERO_SECONDARY = buttonClass({ variant: 'secondary', size: 'lg', className: 'max-sm:w-full' })

const HERO_FIELD ='flex min-h-[58px] min-w-0 cursor-text items-center gap-2.5 rounded-[13px] border border-transparent bg-white px-3.5 py-1.5 transition duration-150 ease-out hover:border-line focus-within:border-brand-700 focus-within:ring-2 focus-within:ring-brand-600/20 focus-within:hover:border-brand-700'
const HERO_INPUT = 'block w-full min-w-0 bg-transparent text-base text-ellipsis text-ink-900 outline-none placeholder:text-ink-500'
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
    <div className="@container mt-1 w-full">
    <form role="search" aria-label="Find opportunities" onSubmit={onSubmit} className="grid gap-2 rounded-[20px] border border-line bg-surface p-2 shadow-lift @sm:grid-cols-2 @min-[30rem]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
      <label className={`${HERO_FIELD} @sm:col-span-2 @min-[30rem]:col-span-3`}><Icon name="search" size={20} className="shrink-0 text-brand-700" />
        <span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-ink-700">Looking for</span>
          <input aria-label="What would you like to do?" value={q} onChange={(e) => setQ(e.currentTarget.value)} placeholder="Teaching, food relief, climate…" className={HERO_INPUT} /></span></label>
      <label className={HERO_FIELD}><Icon name="globe" size={20} className="shrink-0 text-brand-700 @min-[30rem]:@max-[34rem]:hidden" />
        <span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-ink-700">Country</span>
          <select aria-label="Country (optional)" value={country} onChange={(e) => setCountry(e.currentTarget.value)} className="h-6 w-full min-w-0 cursor-pointer overflow-hidden whitespace-nowrap bg-transparent text-[15px] text-ellipsis text-ink-900 outline-none">
            <option value="">Any country</option>
            {COUNTRY_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select></span></label>
      <label className={HERO_FIELD}><Icon name="map-pin" size={20} className="shrink-0 text-brand-700 @min-[30rem]:@max-[34rem]:hidden" />
        <span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-ink-700">City</span>
          <input aria-label="City" value={place} onChange={(e) => setPlace(e.currentTarget.value)} placeholder="Any city" className={HERO_INPUT} /></span></label>
      <button className="inline-flex min-h-[58px] items-center justify-center gap-1.5 whitespace-nowrap rounded-[13px] bg-brand-700 px-5 text-[15px] font-semibold text-white transition duration-150 ease-out hover:bg-brand-800 @sm:col-span-2 @min-[30rem]:col-span-1">Find opportunities<Icon name="chevron-right" size={17} /></button>
    </form>
    </div>
  )
}
