import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { buttonClass } from '../ui'
import { Icon } from '../Icon'
import { buildMapPoints } from '../../lib/mapPoints'
import { searchOpportunities, listOrganizations } from '../../lib/platform'
import { getUpcomingEvents } from '../../lib/events'
import { describePlace, placesFromPoints } from '../../lib/globePlaces'
import { TRUST_V2_LIVE } from '../../lib/trust'

// The 3D renderer (three.js) is its own chunk, fetched only once this section is near the viewport.
const WorldkinGlobe = lazy(() => import('./WorldkinGlobe'))

/** Same limit and query keys as the /map page, so both share one cache and no new request shape is introduced. */
const LIMIT = 100

function webglAvailable() {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}

function useMedia(query: string) {
  return useSyncExternalStore(
    (on) => { const m = window.matchMedia?.(query); m?.addEventListener('change', on); return () => m?.removeEventListener('change', on) },
    () => window.matchMedia?.(query).matches ?? false,
    () => false,
  )
}

/** Any failure inside the 3D view (texture, renderer) falls back to the static picture instead of breaking the page. */
class GlobeBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

/** Static stand-in: used before loading, without WebGL, after a lost context or a failure. */
function StaticGlobe({ note }: { note?: string }) {
  return (
    <div className="relative grid h-full w-full place-items-center">
      <div aria-hidden className="aspect-square w-[min(78%,420px)] rounded-full bg-[radial-gradient(circle_at_32%_28%,var(--color-sage-200)_0%,var(--color-brand-600)_48%,var(--color-forest-900)_100%)] opacity-90 shadow-[0_0_80px_-10px_rgb(47_143_106/0.55)]" />
      {note && <p className="absolute bottom-3 left-1/2 w-max max-w-[90%] -translate-x-1/2 rounded-full bg-forest-900/70 px-3 py-1 text-center text-xs text-sage-200">{note}</p>}
    </div>
  )
}

export function HomeGlobeSection() {
  const ref = useRef<HTMLElement>(null)
  // Browsers without IntersectionObserver simply load at once.
  const noObserver = typeof window !== 'undefined' && typeof IntersectionObserver === 'undefined'
  const [near, setNear] = useState(noObserver) // ever came close: start loading
  const [inView, setInView] = useState(noObserver) // on screen now: draw frames
  const [lost, setLost] = useState(false)
  // Probed only once the section is close, so a visitor who never scrolls here never creates a WebGL context.
  const gl = useMemo(() => (near ? webglAvailable() : null), [near])
  const reducedMotion = useMedia('(prefers-reduced-motion: reduce)')
  const coarsePointer = useMedia('(pointer: coarse)')

  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => { setInView(e.isIntersecting); if (e.isIntersecting) setNear(true) }, { rootMargin: '200px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  const opps = useQuery({ queryKey: ['map', 'opps', ''], queryFn: async () => (await searchOpportunities({ country: undefined, pageSize: LIMIT, sort: 'soonest' })), enabled: near })
  const events = useQuery({ queryKey: ['map', 'events', ''], queryFn: () => getUpcomingEvents(Date.now(), { limit: LIMIT + 1, country: undefined }), enabled: near })
  const orgs = useQuery({ queryKey: ['map', 'orgs', ''], queryFn: async () => (await listOrganizations({ country: undefined, pageSize: LIMIT })), enabled: near })
  const places = useMemo(
    () => placesFromPoints(buildMapPoints(opps.data?.rows ?? [], (events.data ?? []).slice(0, LIMIT), orgs.data?.rows ?? []).points),
    [opps.data, events.data, orgs.data],
  )
  const loading = near && (opps.isPending || events.isPending || orgs.isPending)
  const failed = opps.isError || events.isError || orgs.isError
  const shown = places.slice(0, 8)

  const fallback = <StaticGlobe note={gl === false ? '3D view is not available on this device' : lost ? '3D view paused by the browser' : undefined} />

  return (
    <section ref={ref} aria-labelledby="globe-h" className="relative overflow-hidden bg-forest-900 text-white">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(55%_60%_at_80%_40%,rgb(47_143_106/0.30),transparent_70%),radial-gradient(40%_45%_at_5%_100%,rgb(200_105_46/0.14),transparent_70%)]" />
      <div className="wk-wrap relative grid items-center gap-8 py-14 sm:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-12">
        <div className="min-w-0">
          <p className="wk-eyebrow text-sage-200">Where Worldkin is</p>
          <h2 id="globe-h" className="mt-2 text-title font-bold tracking-tight">A World Connected by Community</h2>
          <p className="mt-3 max-w-lg text-lead text-sage-200">
            Cities with public listings on Worldkin: published opportunities, upcoming events and approved organizations. Shown at city level only — never a person’s location.
          </p>
          <div className="mt-6">
            <h3 className="text-sm font-semibold text-white">Places on the globe</h3>
            <div aria-live="polite" className="mt-2 text-sm text-sage-200">
              {!near || loading ? <p>Loading places…</p>
                : failed ? <p>Places could not be loaded right now. The map still lists every public listing.</p>
                : places.length === 0 ? <p>No public listing has a known city yet.</p>
                : (
                  <>
                    <ul className="flex flex-col divide-y divide-white/10 border-y border-white/10">
                      {shown.map((g) => (
                        <li key={g.key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2">
                          <span className="font-medium text-white">{g.area}</span>
                          <span className="text-[13px]">{describePlace(g)}</span>
                        </li>
                      ))}
                    </ul>
                    {places.length > shown.length && <p className="mt-2 text-[13px]">and {places.length - shown.length} more {places.length - shown.length === 1 ? 'place' : 'places'} on the map.</p>}
                  </>
                )}
            </div>
            <p className="mt-3 text-[13px] text-sage-200/80">{TRUST_V2_LIVE ? 'From current public listings, not live activity.' : 'From current public listings, including test and demo records. Not live activity.'}</p>
          </div>
          <Link to="/map" className={buttonClass({ variant: 'inverse', size: 'lg', className: 'mt-7' })}><Icon name="map-pin" size={18} />Explore on the Map</Link>
        </div>
        <figure className="m-0 min-w-0">
          <div className="relative mx-auto aspect-square w-full max-w-[560px]">
            {near && gl && !lost ? (
              <GlobeBoundary fallback={fallback}>
                <Suspense fallback={<StaticGlobe note="Loading globe…" />}>
                  <WorldkinGlobe places={failed ? [] : places} paused={!inView} reducedMotion={reducedMotion} coarsePointer={coarsePointer} onContextLost={() => setLost(true)} />
                </Suspense>
              </GlobeBoundary>
            ) : fallback}
          </div>
          <figcaption className="sr-only">Decorative 3D globe. Terracotta dots mark the cities listed beside it; the list carries the same information.</figcaption>
        </figure>
      </div>
    </section>
  )
}

/** Hero fallback: a calm Earth-toned disc (no WebGL, or while the 3D view loads). */
function HeroStaticGlobe() {
  return <div aria-hidden className="mx-auto aspect-square w-[82%] rounded-full bg-[radial-gradient(circle_at_34%_30%,#9cc9e6_0%,#3f7fb3_42%,#1d4a73_78%,#13324f_100%)] opacity-90" />
}

/**
 * The same realistic globe, for the home hero: transparent, no panel, slowly turning. Terracotta dots mark cities with
 * public listings (same queries as /map). Decorative to assistive technology; the map page carries the information.
 */
export function HeroGlobe() {
  const ref = useRef<HTMLDivElement>(null)
  const noObserver = typeof window !== 'undefined' && typeof IntersectionObserver === 'undefined'
  const [near, setNear] = useState(noObserver)
  const [inView, setInView] = useState(noObserver)
  const [lost, setLost] = useState(false)
  const gl = useMemo(() => (near ? webglAvailable() : null), [near])
  const reducedMotion = useMedia('(prefers-reduced-motion: reduce)')
  const coarsePointer = useMedia('(pointer: coarse)')

  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => { setInView(e.isIntersecting); if (e.isIntersecting) setNear(true) }, { rootMargin: '200px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  const opps = useQuery({ queryKey: ['map', 'opps', ''], queryFn: async () => (await searchOpportunities({ country: undefined, pageSize: LIMIT, sort: 'soonest' })), enabled: near })
  const events = useQuery({ queryKey: ['map', 'events', ''], queryFn: () => getUpcomingEvents(Date.now(), { limit: LIMIT + 1, country: undefined }), enabled: near })
  const orgs = useQuery({ queryKey: ['map', 'orgs', ''], queryFn: async () => (await listOrganizations({ country: undefined, pageSize: LIMIT })), enabled: near })
  const places = useMemo(
    () => placesFromPoints(buildMapPoints(opps.data?.rows ?? [], (events.data ?? []).slice(0, LIMIT), orgs.data?.rows ?? []).points),
    [opps.data, events.data, orgs.data],
  )
  const failed = opps.isError || events.isError || orgs.isError
  const fallback = <HeroStaticGlobe />

  return (
    <figure className="relative m-0 min-w-0">
      {/* Soft forest-green ambience behind the Earth; no panel, no frame. */}
      <div aria-hidden className="pointer-events-none absolute inset-[8%] rounded-full bg-[radial-gradient(closest-side,rgb(47_143_106/0.22),transparent)] blur-2xl" />
      <div ref={ref} className="relative mx-auto aspect-square w-full max-w-[300px] sm:max-w-[420px] lg:max-w-[540px]">
        {near && gl && !lost ? (
          <GlobeBoundary fallback={fallback}>
            <Suspense fallback={fallback}>
              <WorldkinGlobe places={failed ? [] : places} paused={!inView} reducedMotion={reducedMotion} coarsePointer={coarsePointer} onContextLost={() => setLost(true)} />
            </Suspense>
          </GlobeBoundary>
        ) : fallback}
      </div>
      <figcaption className="sr-only">Decorative 3D Earth. Terracotta dots mark cities with public listings; the map page lists them.</figcaption>
    </figure>
  )
}
