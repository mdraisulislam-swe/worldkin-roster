/**
 * Home page sections added in the December 2026 refinement. Everything shown comes from live data or from statements
 * that the platform already enforces; empty data shows an honest empty state or hides the section.
 */
import { useQuery } from '@tanstack/react-query'
import { getShiftAvailability } from '../../lib/api'
import type { ShiftSeats } from '../../lib/seats'
import { pickCardPhotos, type CausePhoto } from '../../lib/causeImages'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router'
import { Icon, type IconName } from '../Icon'
import { CompensationBadge } from '../cards'
import { CategoryText } from '../CategoryIcon'
import { OrgTrustBadge } from '../OrgTrustBadge'
import { MODE_LABELS } from '../../lib/format'
import { eventTitle, type PublicEvent } from '../../lib/events'
import { STORIES, type Story } from '../../lib/stories'
import { demoStories } from '../../lib/previewDemo'
import { SUPPORT_EMAIL } from '../../lib/siteContent'
import type { PlatformStats } from '../../lib/platform'

function useReducedMotion() {
  return useSyncExternalStore(
    (on) => { const m = window.matchMedia?.('(prefers-reduced-motion: reduce)'); m?.addEventListener('change', on); return () => m?.removeEventListener('change', on) },
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
    () => false,
  )
}

/** True once the element has been on screen (never resets). Without IntersectionObserver it is true at once. */
function useSeenOnce<T extends Element>() {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(() => typeof window !== 'undefined' && typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect() } }, { threshold: 0.35 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return [ref, seen] as const
}

/* ───────────────────────── Impact statistics ───────────────────────── */

function CountUp({ value, run }: { value: number; run: boolean }) {
  const reduced = useReducedMotion()
  const [shown, setShown] = useState(0)
  useEffect(() => {
    if (!run || reduced) return
    let raf = 0
    const t0 = performance.now(), dur = 1400
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / dur)
      setShown(Math.round(value * (1 - Math.pow(1 - p, 3))))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [run, reduced, value])
  const n = reduced || !run ? (reduced ? value : 0) : shown
  return <>{n.toLocaleString()}</>
}

const STAT_CARDS: { key: keyof PlatformStats; label: string; caption: string; icon: IconName }[] = [
  { key: 'volunteers', label: 'Volunteers', caption: 'registered', icon: 'users' },
  { key: 'verified_organizations', label: 'Organizations', caption: 'approved', icon: 'building' },
  { key: 'active_opportunities', label: 'Open opportunities', caption: 'open now', icon: 'briefcase' },
  { key: 'verified_hours', label: 'Verified hours', caption: 'confirmed by organizations', icon: 'clock' },
]

/** Four live counts that count up once when first seen. Pending shows "…", errors show "—": never a made-up number. */
export function ImpactStats({ stats, pending, error, note }: { stats: PlatformStats | undefined; pending: boolean; error: boolean; note: string }) {
  const [ref, seen] = useSeenOnce<HTMLDListElement>()
  return (
    <section aria-labelledby="stats-h" className="wk-wrap pb-14 pt-14 sm:pb-20 sm:pt-16">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <h2 id="stats-h" className="text-title font-bold tracking-tight">Impact so far</h2>
        <p className="text-[13px] text-ink-500">{note}</p>
      </div>
      <dl ref={ref} className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {STAT_CARDS.map((c) => (
          <div key={c.key} className="flex flex-col-reverse items-start rounded-2xl border border-line bg-white p-5 shadow-card sm:p-6">
            <dt className="text-sm text-ink-700"><strong className="block font-semibold text-ink-900">{c.label}</strong>{c.caption}</dt>
            <dd className="mb-1 font-display text-figure font-bold tabular-nums text-forest-900">
              {pending ? '…' : error || !stats ? '—' : <CountUp value={Math.round(Number(stats[c.key] ?? 0))} run={seen} />}
            </dd>
            <span aria-hidden className="mb-4 grid h-11 w-11 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon name={c.icon} size={20} /></span>
          </div>
        ))}
      </dl>
    </section>
  )
}

/* ───────────────────────── How it works ───────────────────────── */

const JOURNEYS = {
  volunteer: { tab: 'For volunteers', steps: [
    { title: 'Discover', text: 'Search by cause, place, date and skill.', icon: 'search' },
    { title: 'Participate', text: 'Seats can never be overbooked; waitlists are first-come and transparent.', icon: 'calendar' },
    { title: 'Create impact', text: 'Hours are confirmed by organization staff — never self-reported — and collect in your passport.', icon: 'award' },
  ] },
  organization: { tab: 'For organizations', steps: [
    { title: 'Get approved', text: 'Send your details once; an administrator decides and gives a reason.', icon: 'shield-check' },
    { title: 'Fill your roster', text: 'Open sign-up or applications, offers with a deadline, and automatic waitlists.', icon: 'users' },
    { title: 'Confirm the work', text: 'Record who came. Each record is final and kept in the audit log.', icon: 'check-circle' },
  ] },
} as const satisfies Record<string, { tab: string; steps: { title: string; text: string; icon: IconName }[] }>
type Mode = keyof typeof JOURNEYS

/** Three steps that light up one after another (once per view of a tab); reduced motion shows the final state at once. */
export function HowItWorks() {
  const reduced = useReducedMotion()
  const [ref, seen] = useSeenOnce<HTMLDivElement>()
  const [mode, setMode] = useState<Mode>('volunteer')
  const [active, setActive] = useState(0)
  useEffect(() => {
    if (!seen || reduced || active >= 2) return
    const t = setTimeout(() => setActive((a) => a + 1), 1100)
    return () => clearTimeout(t)
  }, [seen, reduced, active, mode])
  const shown = reduced ? 2 : active
  const steps = JOURNEYS[mode].steps
  const pick = (m: Mode) => { setMode(m); setActive(0) }

  return (
    <section aria-labelledby="how-h" className="mt-16 bg-mint-100 sm:mt-24">
      <div ref={ref} className="wk-wrap py-14 sm:py-20">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <h2 id="how-h" className="text-title font-bold tracking-tight text-forest-900">A connected journey, not just a listings board</h2>
            <p className="mt-3 leading-relaxed text-ink-700">Approval comes before publishing. It does not confirm registration or safeguarding, so read each listing and ask.</p>
          </div>
          <div role="tablist" aria-label="Choose a journey" className="inline-flex w-fit shrink-0 rounded-full border border-forest-900/10 bg-white p-1 shadow-card">
            {(Object.keys(JOURNEYS) as Mode[]).map((m) => (
              <button key={m} type="button" role="tab" id={`how-tab-${m}`} aria-selected={mode === m} aria-controls="how-panel" onClick={() => pick(m)}
                className={`min-h-11 rounded-full px-5 text-[14.5px] font-semibold transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 ${mode === m ? 'bg-forest-900 text-white' : 'text-forest-900 hover:bg-mint-100'}`}>
                {JOURNEYS[m].tab}
              </button>
            ))}
          </div>
        </div>

        <div id="how-panel" role="tabpanel" aria-labelledby={`how-tab-${mode}`} className="relative mt-10 sm:mt-12">
          {/* Track and fill join the three circles (desktop); the fill grows with the active step. */}
          <div aria-hidden className="absolute left-[16.66%] right-[16.66%] top-7 hidden h-1 rounded-full bg-forest-900/12 md:block">
            <div className="h-full rounded-full bg-brand-700 transition-[width] duration-700 ease-out motion-reduce:transition-none" style={{ width: `${(shown / 2) * 100}%` }} />
          </div>
          <ol className="relative grid gap-8 md:grid-cols-3 md:gap-6">
            {steps.map((s, i) => {
              const on = i <= shown
              return (
                <li key={s.title} className="flex gap-4 md:flex-col md:items-center md:text-center">
                  <span aria-hidden className={`grid h-14 w-14 shrink-0 place-items-center rounded-full border-2 font-display text-lg font-bold transition-colors duration-500 motion-reduce:transition-none ${on ? 'border-forest-900 bg-forest-900 text-white' : 'border-brand-600 bg-white text-brand-700'}`}>
                    {on && i < shown ? <Icon name="check" size={22} /> : i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 md:justify-center"><Icon name={s.icon} size={17} className="text-brand-700" /><strong className="font-display text-[18px] text-forest-900">Step {i + 1}: {s.title}</strong></span>
                    <span className="mt-1.5 block max-w-xs text-[15px] leading-relaxed text-ink-700 md:mx-auto">{s.text}</span>
                  </span>
                </li>
              )
            })}
          </ol>
        </div>
      </div>
    </section>
  )
}

/* ───────────────────────── Upcoming events ───────────────────────── */

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
const dateFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const dayFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric' })
const monFmt = new Intl.DateTimeFormat(undefined, { month: 'short' })

function EventCard({ e, now, photo }: { e: PublicEvent; now: number; photo: CausePhoto }) {
  const o = e.opportunities!
  const start = new Date(e.starts_at), end = new Date(e.ends_at)
  const live = start.getTime() <= now && now < end.getTime()
  const where = o.mode === 'remote' ? 'Online' : [o.city, o.country_code].filter(Boolean).join(', ') || MODE_LABELS[o.mode]
  // Uploaded event banner first; otherwise a licensed photo for the cause (illustrative, not this event).
  const [failed, setFailed] = useState<string[]>([])
  const cover = o.banner_url && !failed.includes(o.banner_url) ? o.banner_url : !failed.includes(photo.src) ? photo.src : null
  const deadline = o.application_deadline ? new Date(o.application_deadline) : null
  // Seats left for this exact shift, from the same public availability read the opportunity cards use.
  const avail = useQuery({ queryKey: ['availability', o.id], queryFn: () => getShiftAvailability(o.id), staleTime: 60_000 })
  const row = ((avail.data ?? []) as ShiftSeats[]).find((r) => r.shift_id === e.id)
  const left = row && row.capacity > 0 ? Math.max(0, row.capacity - row.confirmed) : null
  return (
    <article className="flex h-full flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-lift sm:flex-row">
      <div className="relative aspect-[16/9] shrink-0 bg-brand-50 sm:aspect-auto sm:w-[42%]">
        {cover
          ? <img src={cover} alt={cover === o.banner_url ? '' : photo.alt} loading="lazy" decoding="async" onError={() => setFailed((f) => [...f, cover])} className="absolute inset-0 h-full w-full object-cover" />
          : <span aria-hidden className="absolute inset-0 grid place-items-center text-center text-brand-800"><span><span className="block font-display text-4xl font-bold leading-none">{dayFmt.format(start)}</span><span className="mt-1 block text-sm font-semibold uppercase tracking-wider">{monFmt.format(start)}</span></span></span>}
        <span className="absolute left-3 top-3 rounded-full bg-emerald-700 px-2.5 py-0.5 text-[12px] font-bold text-white">{live ? 'Live now' : 'Upcoming'}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5 p-5">
        <div className="flex flex-wrap items-center gap-2"><CompensationBadge type={o.compensation_type} /><span className="text-[13px] text-ink-700"><CategoryText cause={o.cause} size={14} /></span></div>
        <h3 className="font-display text-[18px] font-bold leading-snug text-ink-900">{eventTitle(e)}</h3>
        <p className="text-[13.5px] text-ink-700">{o.organizations?.name} <OrgTrustBadge name={o.organizations?.name} status={o.organizations?.status} compact /></p>
        <ul className="grid gap-1.5 text-[13.5px] text-ink-700">
          <li className="flex items-center gap-2"><Icon name="calendar" size={15} className="shrink-0 text-brand-700" />{dateFmt.format(start)}</li>
          <li className="flex items-center gap-2"><Icon name="clock" size={15} className="shrink-0 text-brand-700" />{timeFmt.format(start)}–{timeFmt.format(end)}</li>
          <li className="flex items-center gap-2"><Icon name="map-pin" size={15} className="shrink-0 text-brand-700" />{where}</li>
          {deadline && !Number.isNaN(deadline.getTime()) && <li className="flex items-center gap-2"><Icon name="clock" size={15} className="shrink-0 text-brand-700" />Apply by {dateFmt.format(deadline)}</li>}
          {e.capacity > 0 && <li className="flex items-center gap-2"><Icon name="users" size={15} className="shrink-0 text-brand-700" />{e.capacity} {e.capacity === 1 ? 'seat' : 'seats'} in total{left !== null && <> · {left === 0 ? 'full' : `${left} available`}</>}</li>}
        </ul>
        <Link to={`/events/${e.id}`} className="mt-auto inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg bg-brand-700 px-4 text-[14.5px] font-semibold text-white transition-colors hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700">
          Apply as a volunteer<Icon name="chevron-right" size={16} /><span className="sr-only"> — {eventTitle(e)}</span>
        </Link>
      </div>
    </article>
  )
}

/** Two horizontal event cards at a time on desktop; each arrow moves one card. Real upcoming events only. */
export function EventsCarousel({ events, now }: { events: PublicEvent[]; now: number }) {
  const track = useRef<HTMLUListElement>(null)
  const [edge, setEdge] = useState({ start: true, end: true })
  const photos = pickCardPhotos(events.map((e) => ({ id: e.id, cause: e.opportunities!.cause, title: `${eventTitle(e)} ${e.opportunities!.title}` })))
  const sync = useCallback(() => {
    const t = track.current; if (!t) return
    setEdge({ start: t.scrollLeft <= 8, end: t.scrollLeft + t.clientWidth >= t.scrollWidth - 8 })
  }, [])
  useEffect(() => {
    const t = track.current; if (!t) return
    sync()
    const ro = new ResizeObserver(sync); ro.observe(t)
    return () => ro.disconnect()
  }, [sync, events.length])
  const step = (dir: 1 | -1) => {
    const t = track.current; if (!t) return
    const card = t.querySelector('li')
    t.scrollBy({ left: dir * (card ? card.getBoundingClientRect().width + 24 : t.clientWidth), behavior: 'smooth' })
  }
  return (
    <div>
      <ul ref={track} onScroll={sync} aria-label="Upcoming events"
        className="relative flex snap-x snap-mandatory gap-6 overflow-x-auto scroll-smooth pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {events.map((e) => <li key={e.id} className="w-full shrink-0 snap-start lg:w-[calc((100%-1.5rem)/2)]"><EventCard e={e} now={now} photo={photos.get(e.id)!} /></li>)}
      </ul>
      {events.length > 1 && (
        <div className="mt-4 flex justify-end gap-2">
          {([[-1, 'Previous event', 'rotate-180', edge.start], [1, 'Next event', '', edge.end]] as const).map(([dir, label, rot, disabled]) => (
            <button key={dir} type="button" aria-label={label} disabled={disabled} onClick={() => step(dir)}
              className="grid h-11 w-11 place-items-center rounded-xl border border-line bg-white text-ink-900 shadow-card transition hover:border-brand-600 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-line disabled:hover:text-ink-900">
              <Icon name="chevron-right" size={20} className={rot} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/* ───────────────────────── Stories & Insights ───────────────────────── */

const storyDate = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/** Real, approved stories only; with none published the section shows an empty state (no demo content in production). */
function homeStories(): Story[] {
  // Preview builds only (staging project): labelled demo cards while no real story exists. Production: real stories only.
  return __WK_PREVIEW_DEMO__ && STORIES.length === 0 ? demoStories() : STORIES
}

function ReadLink({ s }: { s: Story }) {
  const external = /^https?:\/\//.test(s.href)
  // Forest outline at rest; terracotta fill + white text on hover, deep terracotta while pressed; one shared class
  // for real and demo cards (no conflicting hover overrides, so the label can never turn white on a light fill).
  const cls = 'group/read mt-auto inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg border border-[#183F35] bg-white px-4 text-[14.5px] font-semibold text-[#183F35] transition-colors duration-200 ease-out hover:border-[#A9532F] hover:bg-[#A9532F] hover:text-white active:border-[#8A4224] active:bg-[#8A4224] active:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#183F35]'
  const body = <>Read article<Icon name="chevron-right" size={16} className="transition-transform group-hover/read:translate-x-0.5" /><span className="sr-only"> — {s.title}</span></>
  // Demo cards link nowhere: the action is shown for layout only.
  if (s.sample) return <span aria-disabled="true" className={`${cls} cursor-default`}>Read article<span className="sr-only"> (demo, not available)</span></span>
  return external ? <a href={s.href} target="_blank" rel="noreferrer noopener" className={cls}>{body}<span className="sr-only"> (opens in a new tab)</span></a> : <Link to={s.href} className={cls}>{body}</Link>
}

function StoryImage({ s, className }: { s: Story; className: string }) {
  return s.image
    ? <img src={s.image} alt={s.imageAlt ?? ''} loading="lazy" decoding="async" className={`${className} object-cover`} />
    : <div aria-hidden className={`${className} grid place-items-center bg-neutral-100 text-ink-500`}><Icon name="image" size={28} /></div>
}

function StoryCard({ s, lead }: { s: Story; lead?: boolean }) {
  const when = s.published ? storyDate.format(new Date(s.published)) : 'Not published'
  const meta = [s.author, when, s.readMinutes ? `${s.readMinutes} min read` : null].filter(Boolean).join(' · ')
  return (
    <article className={`group flex h-full overflow-hidden rounded-2xl border border-[#D8D4C8] bg-white shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-lift focus-within:shadow-lift ${lead ? 'flex-col' : 'flex-col sm:flex-row'}`}>
      <StoryImage s={s} className={lead ? 'aspect-[16/10] w-full' : 'aspect-[16/10] w-full sm:aspect-auto sm:w-[38%] sm:shrink-0'} />
      <div className={`flex flex-1 flex-col gap-2.5 ${lead ? 'p-6 sm:p-7' : 'p-5'}`}>
        {s.sample && <span className="w-fit rounded-full bg-amber-50 px-2.5 py-0.5 text-[12px] font-bold text-amber-900">Demo article — preview, not published</span>}
        <span className="w-fit rounded-full bg-[#E8EDE5] px-2.5 py-0.5 text-[12px] font-semibold text-[#183F35]">{s.category}</span>
        <h3 className={`font-display font-bold leading-snug text-[#1F2A24] ${lead ? 'text-2xl sm:text-[28px]' : 'text-[17px]'}`}>{s.title}</h3>
        <p className={`leading-relaxed text-ink-700 ${lead ? 'text-[16px]' : 'line-clamp-2 text-[14.5px]'}`}>{s.excerpt}</p>
        <p className="text-[13px] text-ink-500">{meta}</p>
        <ReadLink s={s} />
      </div>
    </article>
  )
}

/** Editorial layout: one featured story left, two smaller stories right. Hidden entirely until a real article is published. */
export function StoriesSection({ stories = homeStories() }: { stories?: Story[] }) {
  const [lead, ...rest] = stories
  const demo = stories.length > 0 && stories.every((x) => x.sample)
  return (
    <section aria-labelledby="stories-h" className="pt-16 sm:pt-24">
      <div className="wk-wrap">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h2 id="stories-h" className="text-title font-bold tracking-tight text-[#1F2A24]">Stories &amp; Insights</h2>
          <p className="mt-2 text-[17px] leading-relaxed text-ink-700">{demo ? 'Demo preview — sample stories shown only in this preview build, not published articles.' : 'Volunteering, community impact and practical perspectives from the people and organizations on Worldkin.'}</p>
        </div>
        <Link to="/media" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-[15px] font-semibold text-[#183F35] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#183F35]">
          Stories &amp; media<Icon name="chevron-right" size={16} />
        </Link>
      </div>
      {lead ? (
        <div className={`grid gap-5 ${rest.length ? 'lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]' : ''}`}>
          <StoryCard s={lead} lead />
          {rest.length > 0 && <div className="grid gap-5 lg:grid-rows-2">{rest.slice(0, 2).map((s) => <StoryCard key={s.id} s={s} />)}</div>}
        </div>
      ) : (
        // Empty state: the section keeps its place and proportions; nothing is invented while no story is published.
        <div className="grid min-h-[320px] place-items-center rounded-2xl border border-dashed border-[#D8D4C8] bg-[#F6F4EE] px-6 py-12 text-center">
          <div className="max-w-md">
            <span aria-hidden className="mx-auto grid size-14 place-items-center rounded-full bg-white text-[#183F35] shadow-card"><Icon name="image" size={26} /></span>
            <h3 className="mt-5 font-display text-xl font-bold text-[#1F2A24]">The first stories are on their way</h3>
            <p className="mt-2 text-[15.5px] leading-relaxed text-ink-700">Real accounts from volunteers and approved organizations will appear here once they are published with consent.</p>
            <Link to="/media" className="mt-6 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[#183F35] bg-white px-4 text-[14.5px] font-semibold text-[#183F35] transition-colors hover:border-[#A9532F] hover:bg-[#A9532F] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#183F35]">
              Visit Stories &amp; media<Icon name="chevron-right" size={16} />
            </Link>
          </div>
        </div>
      )}
      </div>
    </section>
  )
}

/* ───────────────────────── Why choose Worldkin ───────────────────────── */

/** Each claim restates a rule the platform already enforces and already states elsewhere on the site. */
const BENEFITS: { title: string; text: string; icon: IconName }[] = [
  { title: 'Approved organizations', text: 'An administrator reviews every organization before it can publish, and gives a reason for each decision.', icon: 'shield-check' },
  { title: 'Fair, clear places', text: 'Seats can never be overbooked. Waitlists are first-come and transparent.', icon: 'users' },
  { title: 'Hours you can trust', text: 'Hours are confirmed by organization staff — never self-reported — and collect in your experience passport.', icon: 'award' },
  { title: 'Privacy by design', text: 'Maps show public listings at city level only — never a person’s location.', icon: 'lock' },
]

export function WhyChooseSection() {
  return (
    <section aria-labelledby="why-h" className="wk-wrap py-16 sm:py-24">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-center lg:gap-14">
        <div>
          <h2 id="why-h" className="text-title font-bold tracking-tight text-forest-900">Why choose Worldkin?</h2>
          <p className="mt-4 max-w-md text-[17px] leading-relaxed text-ink-700">One trusted place to find community work, take part fairly, and keep a record the organization itself confirms.</p>
          <Link to="/organizations" className="mt-6 inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-brand-700 underline underline-offset-4 hover:text-forest-900">Meet the approved organizations<Icon name="chevron-right" size={16} /></Link>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2">
          {BENEFITS.map((b) => (
            <li key={b.title} className="rounded-2xl border border-line bg-white p-6 shadow-card transition duration-200 hover:-translate-y-0.5 hover:shadow-lift">
              <span aria-hidden className="grid h-11 w-11 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon name={b.icon} size={20} /></span>
              <h3 className="mt-4 font-display text-[18px] font-bold text-forest-900">{b.title}</h3>
              <p className="mt-1.5 text-[15px] leading-relaxed text-ink-700">{b.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

/* ───────────────────────── FAQ preview ───────────────────────── */

const FAQ: [string, string][] = [
  ['What is Worldkin Roster?', 'A platform where approved organizations publish volunteering, internship and community opportunities, and volunteers find them, take part and build a record of confirmed experience.'],
  ['How are organizations approved?', 'An organization sends its details once. An administrator reviews them and gives a reason for the decision. Approval comes before publishing; it does not confirm registration or safeguarding, so read each listing and ask.'],
  ['How are my volunteer hours recorded?', 'Organization staff record who came. Hours are never self-reported, and confirmed hours collect in your experience passport.'],
  ['What happens if a shift is full?', 'Seats can never be overbooked. You can join a first-come, transparent waitlist instead.'],
  ['Is my location shared?', 'No. Maps show public listings at city level only — never a person’s location.'],
]

export function FaqSection() {
  return (
    <section aria-labelledby="faq-h" className="bg-mint-100">
      <div className="wk-wrap grid gap-8 py-14 sm:py-20 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:gap-14">
        <div>
          <h2 id="faq-h" className="text-title font-bold tracking-tight text-forest-900">Frequently asked questions</h2>
          <p className="mt-3 text-ink-700">Something else on your mind? Write to us.</p>
        </div>
        <div className="divide-y divide-forest-900/10 rounded-2xl border border-forest-900/10 bg-white px-5 shadow-card sm:px-6">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group py-1">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-lg py-3 font-display text-[16.5px] font-semibold text-forest-900 transition-colors hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 [&::-webkit-details-marker]:hidden">
                {q}
                <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-mint-100 text-brand-700 transition-transform duration-200 group-open:rotate-45"><svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg></span>
              </summary>
              <p className="pb-4 pr-10 text-[15.5px] leading-relaxed text-ink-700">{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}

/* ───────────────────────── Questions? Reach out ───────────────────────── */

/** Uses the owner-approved support address from `lib/siteContent.ts`; no other contact details are invented. */
export function ContactSection() {
  return (
    <section aria-labelledby="contact-h" className="wk-wrap py-16 sm:py-20">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center lg:gap-14">
        <div>
          <h2 id="contact-h" className="text-title font-bold tracking-tight text-forest-900">Questions? Reach out.</h2>
          <p className="mt-3 max-w-lg text-[17px] leading-relaxed text-ink-700">Ask about the platform, an organization or a listing, or tell us what could work better. For a safety concern, use the report form so it reaches the right people.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a href={`mailto:${SUPPORT_EMAIL}`} className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-brand-700 px-5 text-[15px] font-semibold text-white transition-colors hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700"><MailIcon />Email Worldkin</a>
            <Link to="/report-concern" className="inline-flex min-h-12 items-center gap-2 rounded-lg border border-line bg-white px-5 text-[15px] font-semibold text-forest-900 transition-colors hover:border-brand-600 hover:text-brand-700"><Icon name="flag" size={17} />Report a concern</Link>
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-white p-6 shadow-card sm:p-8">
          <span aria-hidden className="grid h-12 w-12 place-items-center rounded-xl bg-sand-100 text-terracotta-700"><MailIcon size={22} /></span>
          <h3 className="mt-4 font-display text-[18px] font-bold text-forest-900">Official contact email</h3>
          <a href={`mailto:${SUPPORT_EMAIL}`} className="mt-1 inline-block break-all text-[16px] font-semibold text-brand-700 underline underline-offset-4 hover:text-forest-900">{SUPPORT_EMAIL}</a>
          <p className="mt-3 text-[14.5px] leading-relaxed text-ink-700">For support and safeguarding questions. Please do not send passwords or one-time codes by email.</p>
        </div>
      </div>
    </section>
  )
}

function MailIcon({ size = 18 }: { size?: number }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2.5" /><path d="m3 7 9 6 9-6" /></svg>
}
