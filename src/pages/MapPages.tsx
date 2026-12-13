import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { Alert, Button, Card, Checkbox, EmptyState, ErrorState, PageHeader, Select, TextArea, TextField, buttonClass } from '../components/ui'
import { Icon } from '../components/Icon'
import { WorldMap } from '../components/WorldMap'
import { AvailabilityPanel, MapFilterSheet, MapLegend, PlacePreview, ResultItem, ResultSkeletons } from '../components/map/MapParts'
import { CAUSE_LABELS } from '../lib/format'
import { Constants } from '../lib/database.types'
import { COUNTRY_OPTIONS, COUNTRY_VIEW, WORLD_VIEW, countryName, findPlace, isCountryCode, type LatLngZoom } from '../lib/geo'
import { buildMapPoints } from '../lib/mapPoints'
import {
  EMPTY_MAP_FILTERS, cityCounts, inBounds, type Bounds, countMapFilters, mapChips, matchesPoint, placesLabel, readMapFilters, sortPoints, writeMapFilters,
  type MapFilters, type MapLayer, type MapSort,
} from '../lib/mapFilters'
import type { MapPoint } from '../lib/mapKinds'
import { searchOpportunities, listOrganizations } from '../lib/platform'
import { getUpcomingEvents } from '../lib/events'
import { toAppError } from '../lib/errors'
import { fieldErrors } from '../lib/validation'
import {
  CONTACT_METHODS, EMERGENCY_BACKEND_LIVE, EMERGENCY_CATEGORIES, NEXT_STATUS, STATUS_LABEL, URGENCY, emergencyRequestSchema, type EmergencyStatus,
} from '../lib/emergency'

const LAYERS: [MapLayer, string, string][] = [['all', 'All', 'All'], ['opp', 'Opportunities', 'Opportunities'], ['event', 'Events', 'Events'], ['org', 'Organizations', 'Orgs'], ['volunteers', 'Volunteers', 'Volunteers']]

type GeoState = { status: 'idle' | 'explain' | 'asking' | 'denied' | 'unavailable' | 'ok'; coords?: { lat: number; lng: number } }

/** Explains first, then asks the browser — only after the visitor presses the button. The position never leaves the device. */
function useDeviceLocation() {
  const [geo, setGeo] = useState<GeoState>({ status: 'idle' })
  const explain = () => setGeo((g) => (g.status === 'ok' ? { ...g } : { status: 'explain' }))
  const cancel = () => setGeo({ status: 'idle' })
  const ask = () => {
    if (!('geolocation' in navigator)) return setGeo({ status: 'unavailable' })
    setGeo({ status: 'asking' })
    navigator.geolocation.getCurrentPosition(
      (p) => setGeo({ status: 'ok', coords: { lat: p.coords.latitude, lng: p.coords.longitude } }),
      (err) => setGeo({ status: err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable' }),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    )
  }
  return { geo, explain, cancel, ask }
}

const wideQuery = '(min-width: 1024px)'
const subscribeWide = (cb: () => void) => { const m = window.matchMedia(wideQuery); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb) }
/** One layout at a time (no hidden duplicate controls): side panel at ≥1024px, full-screen map with a bottom sheet below. */
const useWide = () => useSyncExternalStore(subscribeWide, () => window.matchMedia(wideQuery).matches, () => true)

function viewFor(f: Pick<MapFilters, 'country' | 'city'>): LatLngZoom {
  const place = f.city ? findPlace(f.city) : null
  if (place && (!f.country || place.country === f.country)) return place
  return (f.country && COUNTRY_VIEW[f.country]) || WORLD_VIEW
}

function GeoExplainDialog({ open, onContinue, onCancel }: { open: boolean; onContinue: () => void; onCancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); else if (!open && d.open) d.close() }, [open])
  return (
    <dialog ref={ref} onClose={onCancel} aria-labelledby="geo-h" className="m-auto w-[min(26rem,calc(100%-2rem))] rounded-2xl bg-white p-6 shadow-2xl backdrop:bg-[#172B27]/40">
      <span className="grid size-11 place-items-center rounded-full bg-[#D9EFE7] text-[#0B5148]"><Icon name="locate" size={20} /></span>
      <h2 id="geo-h" className="mt-3 font-display text-xl font-bold text-[#172B27]">Use your location to find places near you</h2>
      <p className="mt-2 text-sm text-[#586863]">Your browser will ask next. Saying yes only centres the map for you. Nothing is saved or shared with anyone.</p>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancel} className={buttonClass({ variant: 'secondary' })}>Not now</button>
        <button type="button" onClick={onContinue} className={buttonClass({})}>Continue</button>
      </div>
    </dialog>
  )
}

/** A10 — Map discovery on a real, interactive map, using public listings only. */
export function MapPage() {
  const [params, setParams] = useSearchParams()
  const f = useMemo(() => readMapFilters(params), [params])
  const wide = useWide()
  const [now] = useState(() => Date.now())
  const [text, setText] = useState(f.q)
  const [sort, setSort] = useState<MapSort>('relevance')
  const [active, setActive] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [bounds, setBounds] = useState<Bounds | null>(null)
  const [stage, setStage] = useState<'peek' | 'half' | 'full'>('half')
  const [sheetOpen, setSheetOpen] = useState(false)
  const [target, setTarget] = useState(() => ({ view: viewFor(f), key: 'initial' }))
  const { geo, explain, cancel, ask } = useDeviceLocation()
  const searchRef = useRef<HTMLInputElement>(null)

  const apply = (next: MapFilters) => { setParams(writeMapFilters(next), { replace: true }) }
  const set = (patch: Partial<MapFilters>) => apply({ ...f, ...patch })
  const fly = (view: LatLngZoom) => setTarget({ view, key: `${view.lat},${view.lng},${view.zoom},${Math.random()}` })
  const goPlace = (patch: Pick<MapFilters, 'country' | 'city'>) => { set(patch); fly(viewFor(patch)) }

  const opps = useQuery({ queryKey: ['map', 'opps', f.country], queryFn: async () => (await searchOpportunities({ country: f.country || undefined, pageSize: 100, sort: 'soonest' })).rows })
  const events = useQuery({ queryKey: ['map', 'events'], queryFn: () => getUpcomingEvents(now, { limit: 100 }) })
  const orgs = useQuery({ queryKey: ['map', 'orgs', f.country], queryFn: async () => (await listOrganizations({ country: f.country || undefined, pageSize: 100 })).rows })
  const built = useMemo(() => buildMapPoints(opps.data ?? [], events.data ?? [], orgs.data ?? []), [opps.data, events.data, orgs.data])
  const error = opps.error ?? events.error ?? orgs.error
  const loading = opps.isPending || events.isPending || orgs.isPending
  const retry = () => { void opps.refetch(); void events.refetch(); void orgs.refetch() }

  const originFor = (g: Pick<MapFilters, 'city'>) => geo.coords ?? (g.city ? findPlace(g.city) : null)
  const origin = originFor(f)
  const volunteers = f.layer === 'volunteers'
  const filtered = useMemo(() => (volunteers ? [] : built.points.filter((p) => matchesPoint(p, f, now, origin))), [built.points, f, now, origin, volunteers])
  const listed = useMemo(() => sortPoints(filtered.filter((p) => inBounds(bounds, p)), sort, origin), [filtered, bounds, sort, origin])
  const activePoint = filtered.find((p) => p.id === active) ?? null
  const countFor = (d: MapFilters) => (d.layer === 'volunteers' ? 0 : built.points.filter((p) => matchesPoint(p, d, now, originFor(d))).length)

  // Places per city (in a country) or per country (whole world), ignoring the city and text so every option stays visible.
  const placeBase = useMemo(() => built.points.filter((p) => matchesPoint(p, { ...f, city: '', q: '', near: '', layer: volunteers ? 'all' : f.layer }, now, null)), [built.points, f, now, volunteers])
  const cities = useMemo(() => cityCounts(placeBase), [placeBase])
  const countries = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of placeBase) if (p.country) m.set(p.country.toUpperCase(), (m.get(p.country.toUpperCase()) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [placeBase])

  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) setActive(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])

  const select = (id: string | null) => { setActive(id); if (id && !wide) setStage((s) => (s === 'peek' ? 'half' : s)) }
  const onSearch = (e: FormEvent) => {
    e.preventDefault()
    const q = text.trim()
    const place = findPlace(q)
    if (place) { setText(''); apply({ ...f, q: '', country: place.country, city: place.city ?? '' }); fly(place) } else set({ q })
  }
  const clearAll = () => { setText(''); apply({ ...EMPTY_MAP_FILTERS, layer: f.layer }); fly(WORLD_VIEW) }
  const chips = [...(f.q ? [{ key: 'q' as const, label: `“${f.q}”` }] : []), ...mapChips(f)]
  const filterCount = countMapFilters(f)
  const scope = f.city ? ` in ${f.city}` : f.country ? ` in ${countryName(f.country)}` : ''
  const countText = loading ? 'Loading places…' : volunteers ? 'Volunteer availability' : filtered.length === 0 ? 'No places match'
    : listed.length < filtered.length ? `${placesLabel(listed.length)} in view · ${filtered.length} match` : `${placesLabel(filtered.length)}${scope}`
  const offMap = built.remote + built.unplaced

  const layerTabs = (compact: boolean) => (
    <div role="group" aria-label="Show on map" className={compact ? 'flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]' : 'flex items-center gap-1 rounded-full bg-[#F7F8F5] p-1'}>
      {LAYERS.map(([k, label, short]) => (
        <button key={k} type="button" aria-pressed={f.layer === k} onClick={() => { set({ layer: k }); setActive(null) }}
          className={compact
            ? `min-h-10 shrink-0 rounded-full border px-3.5 text-sm font-semibold shadow-sm ${f.layer === k ? 'border-[#0B5148] bg-[#0B5148] text-white' : 'border-[#DCE3DE] bg-white text-[#172B27]'}`
            : `min-h-9 rounded-full px-3.5 text-sm font-semibold ${f.layer === k ? 'bg-[#0B5148] text-white' : 'text-[#172B27] hover:bg-white'}`}>{compact ? short : label}</button>
      ))}
    </div>
  )

  const placeholder = wide ? 'Search a place, city or organization' : 'Search a place or city'
  const searchForm = (
    <form role="search" onSubmit={onSearch} className="relative min-w-0 flex-1">
      <label htmlFor="map-q" className="sr-only">Search a place, city or organization</label>
      <Icon name="search" size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#586863]" />
      <input ref={searchRef} id="map-q" type="search" value={text} onChange={(e) => setText(e.currentTarget.value)} maxLength={100} enterKeyHint="search"
        placeholder={placeholder} className="h-11 w-full rounded-xl border border-[#DCE3DE] bg-white pl-10 pr-3 text-sm text-[#172B27] shadow-sm placeholder:text-[#586863] focus:border-[#167C6A] focus:outline-none focus:ring-2 focus:ring-[#D9EFE7]" />
    </form>
  )

  const filtersButton = (label: string) => (
    <button type="button" onClick={() => setSheetOpen(true)} className={`${buttonClass({ variant: 'secondary' })} shrink-0`} aria-haspopup="dialog">
      <Icon name="sliders" size={16} /><span className="max-[400px]:sr-only">{label}</span>{filterCount > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-[#0B5148] px-1 text-[11px] font-bold text-white">{filterCount}</span>}
    </button>
  )

  const breadcrumb = (
    <nav aria-label="Map area" className="flex flex-wrap items-center gap-1 text-sm">
      <button type="button" onClick={() => goPlace({ country: '', city: '' })} className={`min-h-8 rounded px-1 font-semibold ${f.country ? 'text-[#0B5148] hover:underline' : 'text-[#172B27]'}`} aria-current={!f.country ? 'location' : undefined}>World</button>
      {f.country && <><Icon name="chevron-right" size={14} className="text-[#586863]" />
        <button type="button" onClick={() => goPlace({ country: f.country, city: '' })} className={`min-h-8 rounded px-1 font-semibold ${f.city ? 'text-[#0B5148] hover:underline' : 'text-[#172B27]'}`} aria-current={!f.city ? 'location' : undefined}>{countryName(f.country)}</button></>}
      {f.city && <><Icon name="chevron-right" size={14} className="text-[#586863]" /><span className="px-1 font-semibold text-[#172B27]" aria-current="location">{f.city}</span></>}
    </nav>
  )

  const placeChips = !volunteers && !loading && (f.country ? cities.length > 1 || (cities.length === 1 && !f.city) : countries.length > 0) && (
    <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]" role="group" aria-label={f.country ? 'Cities with places' : 'Countries with places'}>
      {f.country
        ? cities.map((c) => <button key={c.city} type="button" aria-pressed={f.city.toLowerCase() === c.city.toLowerCase()} onClick={() => goPlace({ country: f.country, city: f.city.toLowerCase() === c.city.toLowerCase() ? '' : c.city })}
          className={`min-h-9 shrink-0 rounded-full border px-3 text-sm ${f.city.toLowerCase() === c.city.toLowerCase() ? 'border-[#0B5148] bg-[#D9EFE7] font-semibold text-[#0B5148]' : 'border-[#DCE3DE] bg-white text-[#172B27] hover:border-[#167C6A]'}`}>{c.city} · {c.count}</button>)
        : countries.map(([cc, n]) => <button key={cc} type="button" onClick={() => goPlace({ country: cc, city: '' })} className="min-h-9 shrink-0 rounded-full border border-[#DCE3DE] bg-white px-3 text-sm text-[#172B27] hover:border-[#167C6A]">{countryName(cc)} · {n}</button>)}
    </div>
  )

  const chipRow = chips.length > 0 && (
    <div className="flex flex-wrap items-center gap-2" aria-label="Active filters">
      {chips.map((c) => (
        <button key={c.key} type="button" onClick={() => { if (c.key === 'q') setText(''); set(c.key === 'country' ? { country: '', city: '' } : { [c.key]: '' } as Partial<MapFilters>) }}
          className="inline-flex min-h-9 items-center gap-1 rounded-full bg-[#D9EFE7] pl-3 pr-2 text-sm font-medium text-[#0B5148]" aria-label={`Remove filter ${c.label}`}>{c.label}<Icon name="x" size={14} /></button>
      ))}
      <button type="button" onClick={clearAll} className="min-h-9 px-1 text-sm font-semibold text-[#0B5148] underline underline-offset-4">Clear all</button>
    </div>
  )

  const geoNotice = geo.status === 'denied' ? (
    <div role="alert" className="rounded-xl border border-[#DCE3DE] bg-white p-4 text-sm">
      <p className="font-semibold text-[#172B27]">Location is blocked</p>
      <p className="mt-1 text-[#586863]">You can still search by city or country. To use your location, allow it in your browser settings.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={() => searchRef.current?.focus()} className={buttonClass({ variant: 'secondary', size: 'sm' })}>Search a city or country</button>
        <button type="button" onClick={() => goPlace({ country: '', city: '' })} className={buttonClass({ variant: 'ghost', size: 'sm' })}>Browse the whole world</button>
      </div>
    </div>
  ) : geo.status === 'unavailable' ? (
    <div role="alert" className="rounded-xl border border-[#DCE3DE] bg-white p-4 text-sm">
      <p className="font-semibold text-[#172B27]">We can’t find you right now</p>
      <p className="mt-1 text-[#586863]">Check your signal and try again. Nothing was shared.</p>
      <button type="button" onClick={ask} className={`${buttonClass({ variant: 'secondary', size: 'sm' })} mt-3`}>Try again</button>
    </div>
  ) : geo.status === 'ok' ? (
    <p className="flex items-center gap-1.5 text-xs text-[#586863]"><Icon name="lock" size={12} />Your position is shown only on this device. It is not saved or sent to Worldkin.</p>
  ) : null

  const results = (
    <div className="flex flex-col gap-3">
      {geoNotice}
      {error && <ErrorState message={toAppError(error).message} onRetry={retry} />}
      {volunteers ? <AvailabilityPanel /> : loading ? <ResultSkeletons /> : !error && filtered.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE3DE] bg-white p-6 text-center">
          <p className="font-display text-lg font-bold text-[#172B27]">No places match</p>
          <p className="mt-1 text-sm text-[#586863]">Try a wider area, another cause, or remove a filter.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button type="button" onClick={clearAll} className={buttonClass({ size: 'sm' })}>Clear all filters</button>
            <button type="button" onClick={() => goPlace({ country: '', city: '' })} className={buttonClass({ variant: 'secondary', size: 'sm' })}>Zoom out</button>
          </div>
        </div>
      ) : !error && listed.length === 0 ? (
        <div className="rounded-2xl border border-[#DCE3DE] bg-white p-6 text-center">
          <p className="font-semibold text-[#172B27]">Nothing in this part of the map</p>
          <p className="mt-1 text-sm text-[#586863]">{placesLabel(filtered.length)} match elsewhere.</p>
          <button type="button" onClick={() => fly(viewFor(f.city || f.country ? f : { country: '', city: '' }))} className={`${buttonClass({ variant: 'secondary', size: 'sm' })} mt-4`}>Show all {placesLabel(filtered.length)}</button>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {listed.map((p: MapPoint) => <li key={p.id}><ResultItem p={p} active={active === p.id} onSelect={() => select(active === p.id ? null : p.id)} onHover={(on) => setHover(on ? p.id : null)} /></li>)}
        </ul>
      )}
      {!volunteers && !loading && offMap > 0 && (
        <p className="text-xs text-[#586863]">{built.remote > 0 && `${built.remote} remote listing${built.remote === 1 ? '' : 's'}`}{built.remote > 0 && built.unplaced > 0 && ' and '}{built.unplaced > 0 && `${built.unplaced} with an unrecognised place`} {offMap === 1 ? 'is' : 'are'} not on the map. Find {offMap === 1 ? 'it' : 'them'} in <Link className="font-semibold text-[#0B5148] underline" to="/explore">Discover</Link>.</p>
      )}
    </div>
  )

  const sortControl = !volunteers && (
    <label className="flex shrink-0 items-center gap-1.5 text-sm text-[#586863]">Sort
      <select value={sort} onChange={(e) => setSort(e.currentTarget.value as MapSort)} className="min-h-9 rounded-lg border border-[#DCE3DE] bg-white px-2 text-sm font-medium text-[#172B27]">
        <option value="relevance">Relevance</option><option value="name">Name A–Z</option>{origin && <option value="nearest">Nearest</option>}
      </select>
    </label>
  )

  const map = (
    <WorldMap label="Map of opportunities, events and approved organizations" points={filtered} view={target.view} viewKey={target.key}
      user={geo.coords ?? null} activeId={active} hoverId={hover} onSelect={select} onBounds={setBounds} className="h-full w-full" />
  )

  const sheetDialogs = (
    <>
      <MapFilterSheet open={sheetOpen} onClose={() => setSheetOpen(false)} value={f} countFor={countFor} hasOrigin={!!geo.coords}
        cities={cities.map((c) => c.city)} onApply={(next) => { const moved = next.country !== f.country || next.city !== f.city; apply(next); if (moved) fly(viewFor(next)) }} />
      <GeoExplainDialog open={geo.status === 'explain'} onCancel={cancel} onContinue={ask} />
    </>
  )

  const drag = useRef<number | null>(null)
  if (wide) {
    return (
      <div className="flex h-[calc(100dvh-4rem)] min-h-[560px] flex-col bg-[#F7F8F5]">
        <h1 className="sr-only">Map</h1>
        <div className="flex min-h-16 items-center gap-2 border-b border-[#DCE3DE] bg-white px-4 xl:px-6">
          {layerTabs(false)}
          <select aria-label="Cause" value={f.cause} onChange={(e) => set({ cause: e.currentTarget.value as MapFilters['cause'] })} className="hidden min-h-10 max-w-40 rounded-lg border border-[#DCE3DE] bg-white px-2 text-sm 2xl:block">
            <option value="">Any cause</option>{Constants.public.Enums.cause_category.map((c) => <option key={c} value={c}>{CAUSE_LABELS[c]}</option>)}
          </select>
          <select aria-label="Country" value={f.country} onChange={(e) => goPlace({ country: e.currentTarget.value, city: '' })} className="hidden min-h-10 max-w-44 rounded-lg border border-[#DCE3DE] bg-white px-2 text-sm xl:block">
            <option value="">Whole world</option>{COUNTRY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          {filtersButton('More filters')}
          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={explain} disabled={geo.status === 'asking'} className={buttonClass({ variant: 'secondary' })}><Icon name="locate" size={16} />{geo.status === 'asking' ? 'Finding you…' : 'Use my location'}</button>
            <Link to="/map/privacy" className={buttonClass({ variant: 'ghost' })}><Icon name="shield-check" size={16} />Privacy</Link>
          </div>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,360px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
          <aside aria-label="Places" className="flex min-h-0 flex-col border-r border-[#DCE3DE]">
            <div className="space-y-3 border-b border-[#DCE3DE] bg-white p-4">
              {searchForm}
              {breadcrumb}
              {placeChips}
              {chipRow}
            </div>
            <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3">
              <h2 className="text-sm font-semibold text-[#172B27]" aria-live="polite">{countText}</h2>{sortControl}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">{results}</div>
          </aside>
          <div className="relative min-w-0">
            {map}
            {activePoint && (
              <div className="absolute left-4 top-4 z-[600] max-h-[calc(100%-5rem)] w-[min(360px,calc(100%-5rem))] overflow-y-auto rounded-2xl border border-[#DCE3DE] bg-white p-5 shadow-xl">
                <PlacePreview p={activePoint} now={now} onClose={() => setActive(null)} />
              </div>
            )}
            {!activePoint && !volunteers && filtered.length > 0 && <p className="pointer-events-none absolute left-4 top-4 z-[500] max-w-xs rounded-lg bg-white/95 px-3 py-2 text-xs text-[#586863] shadow">Select a pin or a numbered cluster. Clusters zoom in to separate places.</p>}
            <MapLegend className="absolute bottom-6 left-4 z-[500] max-w-[calc(100%-2rem)] rounded-lg bg-white/95 px-3 py-2 shadow" />
          </div>
        </div>
        {sheetDialogs}
      </div>
    )
  }

  // Phones and tablets: full-screen map, floating search, three-stage bottom sheet (peek, half, full).
  const order = ['peek', 'half', 'full'] as const
  const onDown = (e: ReactPointerEvent) => { drag.current = e.clientY }
  const onUp = (e: ReactPointerEvent) => {
    if (drag.current === null) return
    const dy = e.clientY - drag.current; drag.current = null
    const i = order.indexOf(stage)
    if (dy < -30) setStage(order[Math.min(2, i + 1)]); else if (dy > 30) setStage(order[Math.max(0, i - 1)]); else setStage(order[(i + 1) % 3])
  }
  const height = stage === 'peek' ? 'h-[9.5rem]' : stage === 'half' ? 'h-[50%]' : 'h-[calc(100%-7.75rem)]'
  return (
    <div className="relative h-[calc(100dvh-4rem)] min-h-[520px] overflow-hidden bg-[#E8EEEA] [&_.leaflet-top]:top-[7.25rem]!">
      <h1 className="sr-only">Map</h1>
      <div className="absolute inset-0">{map}</div>
      <div className="absolute inset-x-0 top-0 z-[700] space-y-2 p-3">
        <div className="flex items-center gap-2">
          {searchForm}
          {filtersButton('Filters')}
          <button type="button" onClick={explain} disabled={geo.status === 'asking'} aria-label={geo.status === 'asking' ? 'Finding your location' : 'Use my location'} className="grid size-11 shrink-0 place-items-center rounded-xl border border-[#DCE3DE] bg-white text-[#0B5148] shadow-sm"><Icon name="locate" size={18} /></button>
        </div>
        {layerTabs(true)}
      </div>
      <section aria-label="Places" className={`absolute inset-x-0 bottom-0 z-[700] flex flex-col rounded-t-2xl border-t border-[#DCE3DE] bg-white shadow-[0_-8px_24px_rgba(23,43,39,.14)] motion-safe:transition-[height] motion-safe:duration-200 ${height}`}>
        <button type="button" onPointerDown={onDown} onPointerUp={onUp} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setStage(order[(order.indexOf(stage) + 1) % 3]) } }}
          aria-label={stage === 'full' ? 'Collapse the list' : 'Expand the list'} className="flex h-6 w-full shrink-0 touch-none items-center justify-center">
          <span className="h-1.5 w-12 rounded-full bg-[#DCE3DE]" />
        </button>
        <div className="flex items-center justify-between gap-2 px-4 pb-2">
          <h2 className="min-w-0 truncate text-sm font-semibold text-[#172B27]" aria-live="polite">{activePoint ? 'Selected place' : countText}</h2>
          <div className="flex shrink-0 items-center gap-1 rounded-lg bg-[#F7F8F5] p-1" role="group" aria-label="View">
            <button type="button" aria-pressed={stage !== 'full'} onClick={() => setStage('peek')} className={`inline-flex min-h-9 items-center gap-1 rounded-md px-2.5 text-sm font-semibold ${stage !== 'full' ? 'bg-white shadow-sm' : 'text-[#586863]'}`}><Icon name="map" size={15} />Map</button>
            <button type="button" aria-pressed={stage === 'full'} onClick={() => setStage('full')} className={`inline-flex min-h-9 items-center gap-1 rounded-md px-2.5 text-sm font-semibold ${stage === 'full' ? 'bg-white shadow-sm' : 'text-[#586863]'}`}><Icon name="list" size={15} />List</button>
          </div>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-6">
          {activePoint ? (
            <>
              <button type="button" onClick={() => setActive(null)} className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-[#0B5148]"><Icon name="arrow-left-right" size={14} />Back to the list</button>
              <PlacePreview p={activePoint} now={now} onClose={() => setActive(null)} />
            </>
          ) : (
            <>
              {breadcrumb}
              {placeChips}
              {chipRow}
              {sortControl && <div className="flex justify-end">{sortControl}</div>}
              {results}
              <MapLegend className="pt-2" />
              <Link to="/map/privacy" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-[#0B5148]"><Icon name="shield-check" size={15} />Location privacy</Link>
            </>
          )}
        </div>
      </section>
      {sheetDialogs}
    </div>
  )
}

function GeoNotice({ geo }: { geo: GeoState }) {
  if (geo.status === 'denied') return <Alert tone="warning">Location permission was not given. Choose a country instead.</Alert>
  if (geo.status === 'unavailable') return <Alert tone="warning">Your location could not be found on this device. Choose a country instead.</Alert>
  if (geo.status === 'ok') return <p className="text-xs text-ink-500"><Icon name="lock" size={12} className="mr-1 inline" />Your position is shown only on this device. It is not saved or sent to Worldkin.</p>
  return null
}

function useCountryView(country: string) {
  return useMemo(() => ({ view: (country && COUNTRY_VIEW[country]) || WORLD_VIEW, key: country || 'world' }), [country])
}

const LIFECYCLE: EmergencyStatus[] = ['open', 'responders_found', 'in_progress', 'resolved', 'cancelled']

/** A11 — Emergency Volunteer Call. Validates requests; sending is disabled until the reviewed migration is approved. */
export function EmergencyPage() {
  const { session, memberships } = useAuth()
  const verifiedOrgs = memberships.filter((m) => m.organization?.status === 'verified' && (m.role === 'org_admin' || m.role === 'coordinator'))
  const [country, setCountry] = useState('BD')
  const target = useCountryView(isCountryCode(country) ? country : '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [checked, setChecked] = useState(false)
  const { geo, ask } = useDeviceLocation()

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const parsed = emergencyRequestSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)))
    if (!parsed.success) { setChecked(false); return setErrors(fieldErrors(parsed.error)) }
    setErrors({}); setChecked(true)
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <PageHeader title="Emergency Volunteer Call" subtitle="When an approved organization needs urgent local help, volunteers who opted in nearby can say they’re available." />
      <div role="note" className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-rose-900">
        <Icon name="siren" size={22} />
        <p className="text-[15px]"><strong>Worldkin Roster is not an emergency service.</strong> If anyone is in danger, contact your local emergency number first. This network only helps approved organizations find willing volunteers; a response is never guaranteed.</p>
      </div>

      <ul className="grid gap-4 md:grid-cols-3">
        {([['user', 'Volunteers opt in', 'Off by default. Volunteers choose skills, availability and an approximate area (~5 km) — never an exact address.'],
          ['shield-check', 'Approved organizations only', 'Only admins or coordinators of approved organizations can post, with rate limits and a maximum lifetime of 72 hours.'],
          ['lock', 'Contact on the volunteer’s terms', 'Organizations see counts only until a volunteer answers “I’m available”; then only that organization sees their first name and chosen contact.']] as const).map(([i, t, d]) => (
          <li key={t}><Card className="h-full"><span className="grid h-10 w-10 place-items-center rounded-lg bg-brand-50 text-brand-700"><Icon name={i} size={20} /></span><h2 className="mt-3 font-semibold">{t}</h2><p className="mt-1 text-sm text-ink-700">{d}</p></Card></li>
        ))}
      </ul>

      {!EMERGENCY_BACKEND_LIVE && (
        <Alert tone="warning">The emergency module is built in the interface but <strong>not switched on</strong>: its database tables and security rules (migration <em>wk12-B</em>) are written and awaiting the owner’s approval. Until then no request can be sent, and no volunteer receives anything.</Alert>
      )}

      <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <section aria-labelledby="em-form-h" className="min-w-0">
          <Card className="sm:p-7">
            <h2 id="em-form-h" className="text-xl font-semibold">Post an urgent request</h2>
            {!session ? (
              <p className="mt-2 text-sm text-ink-700"><Link className="text-brand-700 underline" to="/signin?as=org&next=/emergency">Sign in as an organization</Link> to post. Requests can only come from approved organizations.</p>
            ) : verifiedOrgs.length === 0 ? (
              <p className="mt-2 text-sm text-ink-700">Only admins or coordinators of an <strong>approved</strong> organization can post requests. Your account has no such role.</p>
            ) : (
              <form className="mt-4 flex flex-col gap-4" onSubmit={onSubmit} noValidate>
                <Select label="Organization" name="org_id" options={verifiedOrgs.map((m) => ({ value: m.org_id, label: m.organization?.name ?? m.org_id }))} />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Select label="Category" name="category" error={errors.category} options={[{ value: '', label: 'Choose…' }, ...EMERGENCY_CATEGORIES.map(([v, l]) => ({ value: v, label: l }))]} />
                  <Select label="Urgency" name="urgency" error={errors.urgency} options={[{ value: '', label: 'Choose…' }, ...URGENCY.map(([v, l]) => ({ value: v, label: l }))]} />
                </div>
                <TextField label="Short title" name="title" maxLength={90} error={errors.title} placeholder="e.g. Sandbag team for flood barrier" />
                <TextArea label="What is needed" name="description" maxLength={1200} error={errors.description} hint="Tasks, timing and what volunteers should bring. No personal data about affected people." />
                <div className="grid gap-4 sm:grid-cols-2">
                  <Select label="Country" name="country_code" value={country} onChange={(e) => setCountry(e.currentTarget.value)} error={errors.country_code} options={COUNTRY_OPTIONS} />
                  <TextField label="City or area" name="city" maxLength={80} error={errors.city} hint="Approximate area only, not an address" />
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <TextField label="Volunteers needed" name="volunteers_needed" type="number" min={1} max={200} error={errors.volunteers_needed} />
                  <TextField label="Expires in (hours)" name="expires_in_hours" type="number" min={1} max={72} defaultValue="24" error={errors.expires_in_hours} />
                  <Select label="Contact method" name="contact_method" error={errors.contact_method} options={CONTACT_METHODS.map(([v, l]) => ({ value: v, label: l }))} />
                </div>
                <TextField label="Skills needed (comma-separated)" name="skills" error={errors.skills} placeholder="First aid, Driving" />
                <TextArea label="Safety information (optional)" name="safety_notes" maxLength={600} error={errors.safety_notes} hint="Protective equipment, meeting point safety, age limits." />
                <div>
                  <Checkbox label="I understand Worldkin Roster is not an emergency service and responses are not guaranteed." name="not_emergency_service_ack" />
                  {errors.not_emergency_service_ack && <p className="mt-1 text-sm text-rose-700">{errors.not_emergency_service_ack}</p>}
                </div>
                <div aria-live="polite">
                  {checked && <Alert tone="info">The request passed every check, but <strong>it was not sent</strong>: the emergency module is awaiting database approval. No volunteer has been contacted.</Alert>}
                </div>
                <div><Button type="submit">Check request</Button></div>
              </form>
            )}
          </Card>
        </section>

        <aside className="flex min-w-0 flex-col gap-4">
          <Card>
            <h2 className="font-semibold">Area</h2>
            <p className="mt-1 text-sm text-ink-500">Requests and volunteer availability are shown as ~5 km areas with counts only. No individual volunteer location is ever displayed.</p>
            <div className="mt-3">
              <WorldMap label="Map of the request area" points={[]} view={target.view} viewKey={target.key} user={geo.coords ?? null} onSelect={() => {}} className="h-72 rounded-xl border border-neutral-100" />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3"><Button type="button" size="sm" variant="secondary" busy={geo.status === 'asking'} onClick={ask}><Icon name="locate" size={16} />Centre on my location</Button></div>
            <div className="mt-2"><GeoNotice geo={geo} /></div>
          </Card>
          <Card>
            <h2 className="font-semibold">Open requests near you</h2>
            <EmptyState title="No live requests">{EMERGENCY_BACKEND_LIVE ? 'Nothing open in your area right now.' : 'The emergency module is not switched on yet, so there are no requests to show.'}</EmptyState>
          </Card>
          <Card>
            <h2 className="font-semibold">Request lifecycle</h2>
            <ol className="mt-2 flex flex-col gap-2 text-sm">
              {LIFECYCLE.map((s) => (
                <li key={s} className="flex flex-wrap items-baseline gap-x-2"><strong>{STATUS_LABEL[s]}</strong>
                  <span className="text-ink-500">{NEXT_STATUS[s].length ? `→ ${NEXT_STATUS[s].map((n) => STATUS_LABEL[n]).join(' / ')}` : 'final'}</span></li>
              ))}
            </ol>
            <p className="mt-2 text-xs text-ink-500">The posting organization can cancel an accidental request at any time; requests close automatically when they expire.</p>
          </Card>
          <Card>
            <h2 className="font-semibold">Your availability</h2>
            <p className="mt-1 text-sm text-ink-700">Volunteers will be able to opt in here with skills and an approximate area. Not available until the module is switched on.</p>
            <label className="mt-3 flex items-center gap-2 text-sm text-ink-500"><input type="checkbox" disabled className="h-4 w-4" />Receive urgent requests (off)</label>
          </Card>
        </aside>
      </div>
    </div>
  )
}

/** A08/A09 — Stories & media: video section. Organization-uploaded media needs the media module (wk08). */
