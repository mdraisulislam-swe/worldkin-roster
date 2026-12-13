import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Icon } from '../Icon'
import { buttonClass } from '../ui'
import { CAUSE_LABELS, MODE_LABELS } from '../../lib/format'
import { Constants } from '../../lib/database.types'
import { ORG_TYPES, ORG_TYPE_LABELS } from '../../lib/platform'
import { COUNTRY_OPTIONS } from '../../lib/geo'
import { KIND_STYLE, type MapPoint, type MapPointKind } from '../../lib/mapKinds'
import { EMPTY_MAP_FILTERS, countMapFilters, placesLabel, type MapFilters } from '../../lib/mapFilters'

const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

/** The marker shape as a small inline glyph, so the list, legend and map use one visual language. */
export function KindGlyph({ kind, size = 12 }: { kind: MapPointKind; size?: number }) {
  const { color, shape } = KIND_STYLE[kind]
  const style = { width: size, height: size, background: color, borderRadius: shape === 'circle' ? '50%' : shape === 'square' ? 3 : 2, transform: shape === 'diamond' ? 'rotate(45deg) scale(.8)' : undefined }
  return <span aria-hidden className="inline-block shrink-0" style={style} />
}

export function DemoBadge() {
  return <span className="inline-flex items-center rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">Demo</span>
}

function KindLabel({ kind }: { kind: MapPointKind }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em]" style={{ color: KIND_STYLE[kind].color }}>
      <KindGlyph kind={kind} size={10} />{KIND_STYLE[kind].label}
    </span>
  )
}

/** One result row. Hover and focus highlight the marker; selecting focuses it on the map. */
export function ResultItem({ p, active, onSelect, onHover }: { p: MapPoint; active: boolean; onSelect: () => void; onHover: (on: boolean) => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (active) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [active])
  return (
    <button ref={ref} type="button" onClick={onSelect} onMouseEnter={() => onHover(true)} onMouseLeave={() => onHover(false)} onFocus={() => onHover(true)} onBlur={() => onHover(false)}
      aria-pressed={active}
      className={`flex w-full items-start gap-3 rounded-xl border bg-white p-3.5 text-left transition hover:border-[#167C6A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#167C6A] ${active ? 'border-[#167C6A] ring-2 ring-[#D9EFE7]' : 'border-[#DCE3DE]'}`}>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2"><KindLabel kind={p.kind} />{p.demo && <DemoBadge />}</span>
        <span className="mt-1 block font-semibold leading-snug text-[#172B27]">{p.title}</span>
        {p.sub && <span className="mt-0.5 block truncate text-sm text-[#586863]">{p.sub}</span>}
      </span>
      <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-xs text-[#586863]"><Icon name="map-pin" size={13} />{p.city || p.area}</span>
    </button>
  )
}

export function ResultSkeletons() {
  return (
    <ul className="flex flex-col gap-2" aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => <li key={i} className="h-[84px] animate-pulse rounded-xl border border-[#DCE3DE] bg-white"><span className="m-3.5 block h-3 w-24 rounded bg-[#E8EEEA]" /><span className="mx-3.5 block h-4 w-3/4 rounded bg-[#E8EEEA]" /></li>)}
    </ul>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 py-1.5 text-sm">
      <dt className="text-[#586863]">{label}</dt><dd className="text-[#172B27]">{children}</dd>
    </div>
  )
}

/** Directions open the visitor's own map app to the city or area centre — never to a private address. */
const directionsUrl = (p: MapPoint) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat.toFixed(4)},${p.lng.toFixed(4)}`

/** Place preview for the selected marker or result. Every value comes from the public listing. */
export function PlacePreview({ p, onClose, now }: { p: MapPoint; onClose: () => void; now: number }) {
  const d = p.detail
  const view = p.kind === 'org' ? 'View organization' : p.kind === 'event' ? 'View event details' : 'View opportunity'
  const status = d.kind === 'event'
    ? (Date.parse(d.startsAt) <= now && Date.parse(d.endsAt) > now ? 'Happening now' : 'Upcoming')
    : d.kind === 'opp' ? 'Open' : null
  return (
    <article aria-labelledby="place-h" className="flex flex-col">
      <div className="flex items-start justify-between gap-3">
        <span className="flex flex-wrap items-center gap-2">
          <KindLabel kind={p.kind} />
          {status && <span className="rounded-md bg-[#D9EFE7] px-1.5 py-0.5 text-[11px] font-semibold text-[#0B5148]">{status}</span>}
          {p.demo && <DemoBadge />}
        </span>
        <button type="button" onClick={onClose} aria-label="Close place preview" className="-m-1.5 grid size-9 shrink-0 place-items-center rounded-lg text-[#586863] hover:bg-[#F7F8F5]"><Icon name="x" size={18} /></button>
      </div>
      {p.cause && <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#586863]">{CAUSE_LABELS[p.cause]}</p>}
      <h2 id="place-h" className="mt-1 font-display text-xl font-bold leading-tight text-[#172B27]">{p.title}</h2>
      {p.sub && p.kind !== 'org' && <p className="mt-1 text-sm text-[#586863]">{p.sub}</p>}

      {d.kind === 'org' && (
        <>
          <p className="mt-2 text-sm text-[#586863]">{[d.orgType ? ORG_TYPE_LABELS[d.orgType] : null, p.cause ? CAUSE_LABELS[p.cause] : null, p.area].filter(Boolean).join(' · ')}</p>
          <p className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="inline-flex items-center gap-1 rounded-md bg-[#D9EFE7] px-2 py-0.5 text-xs font-semibold text-[#0B5148]"><Icon name="shield-check" size={12} />Approved to publish</span>
            <span className="font-semibold text-[#172B27]">{d.openCount === 0 ? 'No open opportunities' : `${d.openCount} open opportunit${d.openCount === 1 ? 'y' : 'ies'}`}</span>
          </p>
          {d.description && <p className="mt-3 line-clamp-3 text-sm text-[#172B27]">{d.description}</p>}
        </>
      )}
      <dl className="mt-3 divide-y divide-[#DCE3DE] border-y border-[#DCE3DE]">
        {d.kind === 'event' && <>
          <Row label="Date">{dayFmt.format(new Date(d.startsAt))}</Row>
          <Row label="Time">{timeFmt.format(new Date(d.startsAt))} – {timeFmt.format(new Date(d.endsAt))}</Row>
          <Row label="Venue">City area only — no public venue listed</Row>
          <Row label="City">{p.area}</Row>
          <Row label="Format">{MODE_LABELS[d.mode]}</Row>
        </>}
        {d.kind === 'opp' && <>
          <Row label="Where">{p.area} (area)</Row>
          <Row label="Mode">{MODE_LABELS[d.mode]}</Row>
          <Row label="Seats">{d.upcomingShifts === 0 ? 'No upcoming shifts listed' : d.openSpots > 0 ? `${d.openSpots} open across ${d.upcomingShifts} shift${d.upcomingShifts === 1 ? '' : 's'}` : 'Upcoming shifts are full'}</Row>
          {d.nextShiftAt && <Row label="Next shift">{dayFmt.format(new Date(d.nextShiftAt))}</Row>}
          <Row label="Compensation">{d.compensation}</Row>
        </>}
        {d.kind === 'org' && <Row label="Place">{p.area}</Row>}
      </dl>
      <p className="mt-2 text-xs text-[#586863]">{p.precision === 'city' ? 'The pin marks the city centre, not an address.' : 'Only the country is known, so the pin marks the country.'}</p>
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <Link to={p.href} className={buttonClass({ className: 'w-full' })}>{view}</Link>
        <a href={directionsUrl(p)} target="_blank" rel="noreferrer" className={buttonClass({ variant: 'secondary' })} aria-label={`Directions to the ${p.precision === 'city' ? 'city' : 'country'} area (opens a map in a new tab)`}>
          <Icon name="external-link" size={16} />Directions
        </a>
      </div>
    </article>
  )
}

export function MapLegend({ className = '' }: { className?: string }) {
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#586863] ${className}`}>
      {(Object.keys(KIND_STYLE) as MapPointKind[]).map((k) => <span key={k} className="inline-flex items-center gap-1.5"><KindGlyph kind={k} size={11} />{KIND_STYLE[k].label}</span>)}
      <span>Places show the centre of a city or area, not street addresses.</span>
    </div>
  )
}

/** The volunteer layer stays off until volunteers can opt in on the server; nothing here is estimated. */
export function AvailabilityPanel() {
  const rows: [string, string, string][] = [
    ['Public organization places', 'City-level pin', 'Shown'],
    ['Public event venues', 'City area; exact venue only if public', 'Shown'],
    ['Volunteer availability areas', 'Broad area, opt-in only', 'Not active yet'],
    ['Live volunteer location', 'Never public. Shared privately.', 'Never on this map'],
  ]
  return (
    <section aria-labelledby="avail-h" className="rounded-2xl border border-[#DCE3DE] bg-white p-5">
      <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#167C6A]">Volunteer availability layer</p>
      <h2 id="avail-h" className="mt-1 font-display text-xl font-bold text-[#172B27]">Where volunteers are available</h2>
      <p className="mt-2 text-sm text-[#586863]">This layer will show broad areas where volunteers have chosen to be visible — never a person, never a street.</p>
      <p className="mt-3 flex items-start gap-2 rounded-xl bg-[#F7F8F5] p-3 text-sm text-[#172B27]"><Icon name="lock" size={16} className="mt-0.5" />
        <span><strong>Off until volunteers opt in.</strong> Worldkin does not collect volunteer locations yet, so no availability area is shown. Areas appear only when volunteers opt in and enough people share an area.</span></p>
      <h3 className="mt-4 text-xs font-bold uppercase tracking-[0.08em] text-[#586863]">What the map can show</h3>
      <ul className="mt-2 divide-y divide-[#DCE3DE]">
        {rows.map(([a, b, c]) => <li key={a} className="flex items-start justify-between gap-3 py-2 text-sm"><span><span className="block font-semibold text-[#172B27]">{a}</span><span className="text-[#586863]">{b}</span></span><span className="shrink-0 text-xs font-semibold text-[#586863]">{c}</span></li>)}
      </ul>
      <Link to="/map/privacy" className="mt-4 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-[#0B5148] underline-offset-4 hover:underline"><Icon name="shield-check" size={16} />How location privacy works</Link>
    </section>
  )
}

const chip = (on: boolean) => `inline-flex min-h-10 items-center rounded-full border px-3.5 text-sm font-medium ${on ? 'border-[#0B5148] bg-[#0B5148] text-white' : 'border-[#DCE3DE] bg-white text-[#172B27] hover:border-[#167C6A]'}`

/** "More filters": a native modal dialog (focus trap, Esc to close). Changes apply on "Show N places". */
export function MapFilterSheet({ open, onClose, value, onApply, countFor, cities, hasOrigin }: {
  open: boolean; onClose: () => void; value: MapFilters; onApply: (f: MapFilters) => void
  countFor: (f: MapFilters) => number; cities: string[]; hasOrigin: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(value)
  useEffect(() => {
    const d = ref.current; if (!d) return
    if (open && !d.open) { setDraft(value); d.showModal() } else if (!open && d.open) d.close()
  }, [open, value])
  const set = (patch: Partial<MapFilters>) => setDraft((f) => ({ ...f, ...patch }))
  const toggle = <K extends keyof MapFilters>(k: K, v: MapFilters[K]) => set({ [k]: draft[k] === v ? '' : v } as Partial<MapFilters>)
  const n = countFor(draft)
  const label = 'block text-xs font-bold uppercase tracking-[0.08em] text-[#586863]'
  const select = 'mt-2 min-h-11 w-full rounded-lg border border-[#DCE3DE] bg-white px-3 text-sm text-[#172B27]'
  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="mf-h"
      className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-md bg-white p-0 shadow-2xl backdrop:bg-[#172B27]/40 max-sm:mt-auto max-sm:h-[88dvh] max-sm:rounded-t-2xl">
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); onApply(draft); onClose() }} className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-[#DCE3DE] px-5 py-4">
          <h2 id="mf-h" className="font-display text-lg font-bold text-[#172B27]">Filters</h2>
          <button type="button" onClick={onClose} aria-label="Close filters" className="grid size-10 place-items-center rounded-lg hover:bg-[#F7F8F5]"><Icon name="x" size={18} /></button>
        </div>
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          <fieldset><legend className={label}>Cause</legend>
            <div className="mt-2 flex flex-wrap gap-2">{Constants.public.Enums.cause_category.map((c) => <button key={c} type="button" aria-pressed={draft.cause === c} onClick={() => toggle('cause', c)} className={chip(draft.cause === c)}>{CAUSE_LABELS[c]}</button>)}</div>
          </fieldset>
          <fieldset><legend className={label}>Work arrangement</legend>
            <div className="mt-2 flex flex-wrap gap-2">{(['onsite', 'hybrid'] as const).map((m) => <button key={m} type="button" aria-pressed={draft.mode === m} onClick={() => toggle('mode', m)} className={chip(draft.mode === m)}>{MODE_LABELS[m]}</button>)}</div>
            <p className="mt-1.5 text-xs text-[#586863]">Remote listings have no place, so they are not on the map.</p>
          </fieldset>
          <fieldset><legend className={label}>Organization type</legend>
            <div className="mt-2 flex flex-wrap gap-2">{ORG_TYPES.map((t) => <button key={t} type="button" aria-pressed={draft.type === t} onClick={() => toggle('type', t)} className={chip(draft.type === t)}>{ORG_TYPE_LABELS[t]}</button>)}</div>
          </fieldset>
          <fieldset><legend className={label}>Country and city</legend>
            <select aria-label="Country" className={select} value={draft.country} onChange={(e) => set({ country: e.currentTarget.value, city: '' })}>
              <option value="">Whole world</option>{COUNTRY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <select aria-label="City" className={select} value={draft.city} disabled={!draft.country || cities.length === 0} onChange={(e) => set({ city: e.currentTarget.value })}>
              <option value="">{draft.country ? 'Any city' : 'Choose a country first'}</option>{cities.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </fieldset>
          <fieldset><legend className={label}>Event date</legend>
            <div className="mt-2 flex flex-wrap gap-2">{([['', 'Any time'], ['week', 'This week'], ['month', 'This month']] as const).map(([v, l]) => <button key={l} type="button" aria-pressed={draft.date === v} onClick={() => set({ date: v })} className={chip(draft.date === v)}>{l}</button>)}</div>
            <p className="mt-1.5 text-xs text-[#586863]">A date shows events only.</p>
          </fieldset>
          <fieldset><legend className={label}>Distance from a place</legend>
            <select aria-label="Distance" className={select} value={draft.near} disabled={!hasOrigin && !draft.city} onChange={(e) => set({ near: e.currentTarget.value as MapFilters['near'] })}>
              <option value="">Any distance</option><option value="10">Within 10 km</option><option value="25">Within 25 km</option><option value="50">Within 50 km</option>
            </select>
            <p className="mt-1.5 text-xs text-[#586863]">Needs a city or “Use my location”. Distances are measured from the city centre.</p>
          </fieldset>
          <div><p className={label}>Availability</p><p className="mt-2 text-sm text-[#586863]">Volunteers — not active yet.</p></div>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-[#DCE3DE] px-5 py-4">
          <button type="button" onClick={() => setDraft({ ...EMPTY_MAP_FILTERS, layer: draft.layer, q: draft.q })} disabled={countMapFilters(draft) === 0}
            className="min-h-11 px-2 text-sm font-semibold text-[#0B5148] underline-offset-4 hover:underline disabled:text-[#586863]/60 disabled:no-underline">Clear all</button>
          <button type="submit" className={buttonClass({ className: 'min-w-44' })}>{n === 0 ? 'No places match' : `Show ${placesLabel(n)}`}</button>
        </div>
      </form>
    </dialog>
  )
}
