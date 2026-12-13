import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet.markercluster'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster/dist/MarkerCluster.css'
import type { LatLngZoom } from '../lib/geo'
import type { Bounds } from '../lib/mapFilters'
import { KIND_STYLE, type MapPoint } from '../lib/mapKinds'

/**
 * Tile provider. Defaults to OpenStreetMap's standard tiles (free, attribution required, light use only).
 * For production traffic set VITE_MAP_TILE_URL / VITE_MAP_TILE_ATTRIBUTION to a licensed provider and add its
 * host to the CSP img-src in vercel.json — see docs/MAP_SETUP.md. A public tile key is not a secret.
 */
const TILE_URL = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUTION = import.meta.env.VITE_MAP_TILE_ATTRIBUTION
  || '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors'

function markerIcon(p: MapPoint, state: 'idle' | 'hover' | 'active') {
  const { color, shape } = KIND_STYLE[p.kind]
  const s = state === 'idle' ? 18 : 24
  const radius = shape === 'circle' ? '50%' : shape === 'square' ? '5px' : '3px'
  const rotate = shape === 'diamond' ? 'transform:rotate(45deg) scale(.82);' : ''
  const halo = state === 'active' ? ',0 0 0 7px rgba(217,239,231,.95),0 0 0 8px #167C6A' : ''
  const box = s + 16
  return L.divIcon({
    className: 'wk-pin',
    html: `<span style="display:grid;place-items:center;width:${box}px;height:${box}px"><span style="display:block;width:${s}px;height:${s}px;border-radius:${radius};${rotate}background:${color};border:3px solid #fff;box-shadow:0 1px 4px rgba(23,43,39,.4)${halo}"></span></span>`,
    iconSize: [box, box], iconAnchor: [box / 2, box / 2],
  })
}

function clusterIcon(c: L.MarkerCluster) {
  const n = c.getChildCount()
  const s = n < 10 ? 38 : n < 100 ? 44 : 50
  return L.divIcon({
    className: 'wk-cluster',
    html: `<span style="display:grid;place-items:center;width:${s}px;height:${s}px;border-radius:50%;background:#0B5148;color:#fff;font:700 14px/1 system-ui,sans-serif;border:3px solid #fff;box-shadow:0 0 0 5px rgba(11,81,72,.18),0 2px 6px rgba(23,43,39,.35)" aria-label="${n} places, select to zoom in">${n}</span>`,
    iconSize: [s, s], iconAnchor: [s / 2, s / 2],
  })
}

type Props = {
  points: MapPoint[]
  /** Change `viewKey` to fly to `view` (e.g. after choosing a country or city). */
  view: LatLngZoom; viewKey: string
  user?: { lat: number; lng: number } | null
  activeId?: string | null
  hoverId?: string | null
  onSelect: (id: string | null) => void
  onBounds?: (b: Bounds) => void
  label: string
  className?: string
}

/**
 * Real, interactive map (Leaflet + licensed raster tiles): drag to pan, scroll / buttons / pinch to zoom,
 * keyboard (+/−, arrows; Tab to markers, Enter to select), clustering with zoom-on-click. The place preview is
 * rendered by the page, not in a Leaflet popup, so it can be read and closed like any other card.
 */
export function WorldMap({ points, view, viewKey, user, activeId, hoverId, onSelect, onBounds, label, className = 'h-[560px]' }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const tiles = useRef<L.TileLayer | null>(null)
  const cluster = useRef<L.MarkerClusterGroup | null>(null)
  const userLayer = useRef<L.LayerGroup | null>(null)
  const markers = useRef(new Map<string, { mk: L.Marker; p: MapPoint }>())
  const [tileState, setTileState] = useState<'loading' | 'ok' | 'error'>('loading')
  const cb = useRef({ onSelect, onBounds })
  useEffect(() => { cb.current = { onSelect, onBounds } }, [onSelect, onBounds])

  // Create the map once.
  useEffect(() => {
    if (!el.current) return
    const m = L.map(el.current, { worldCopyJump: true, minZoom: 2, maxZoom: 18, zoomControl: false, keyboard: true, attributionControl: true })
      .setView([view.lat, view.lng], view.zoom)
    L.control.zoom({ position: 'topright' }).addTo(m)
    m.attributionControl.setPrefix(false)
    let loaded = false, errors = 0
    const layer = L.tileLayer(TILE_URL, { attribution: ATTRIBUTION, maxZoom: 19, crossOrigin: true })
    layer.on('tileload', () => { loaded = true; errors = 0; setTileState('ok') })
    layer.on('tileerror', () => { errors += 1; if (!loaded && errors >= 4) setTileState('error') })
    layer.addTo(m)
    tiles.current = layer
    cluster.current = L.markerClusterGroup({ showCoverageOnHover: false, spiderfyOnMaxZoom: true, maxClusterRadius: 48, iconCreateFunction: clusterIcon }).addTo(m)
    userLayer.current = L.layerGroup().addTo(m)
    const report = () => { const b = m.getBounds(); cb.current.onBounds?.({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() }) }
    m.on('moveend', report)
    m.on('click', () => cb.current.onSelect(null))
    map.current = m
    report()
    const ro = new ResizeObserver(() => m.invalidateSize())
    ro.observe(el.current)
    return () => { ro.disconnect(); m.remove(); map.current = null }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- created once; view changes are handled below
  }, [])

  // Markers: rebuilt only when the set of points changes.
  useEffect(() => {
    const c = cluster.current; if (!c) return
    c.clearLayers(); markers.current.clear()
    const list: L.Marker[] = []
    for (const p of points) {
      const mk = L.marker([p.lat, p.lng], { icon: markerIcon(p, 'idle'), title: `${KIND_STYLE[p.kind].label}: ${p.title}, ${p.area}`, alt: p.title, keyboard: true, riseOnHover: true })
      mk.on('click', (e) => { L.DomEvent.stopPropagation(e); cb.current.onSelect(p.id) })
      markers.current.set(p.id, { mk, p })
      list.push(mk)
    }
    c.addLayers(list)
  }, [points])

  // Selected and hovered markers grow; the selected one gets a mint halo.
  useEffect(() => {
    for (const [id, { mk, p }] of markers.current) {
      const state = id === activeId ? 'active' : id === hoverId ? 'hover' : 'idle'
      mk.setIcon(markerIcon(p, state))
      mk.setZIndexOffset(state === 'idle' ? 0 : 1000)
    }
  }, [activeId, hoverId, points])

  // Fly to a requested view.
  useEffect(() => { map.current?.flyTo([view.lat, view.lng], view.zoom, { duration: 0.7 }) }, [viewKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Reveal the selected marker (from the list): open its cluster if needed.
  useEffect(() => {
    if (!activeId || !cluster.current) return
    const entry = markers.current.get(activeId); if (!entry) return
    const m = map.current
    if (m && m.getBounds().contains(entry.mk.getLatLng()) && cluster.current.getVisibleParent(entry.mk) === entry.mk) return
    cluster.current.zoomToShowLayer(entry.mk)
  }, [activeId])

  // The visitor's own position: shown only on this device, never sent anywhere.
  useEffect(() => {
    const g = userLayer.current; if (!g) return
    g.clearLayers()
    if (user) {
      L.circleMarker([user.lat, user.lng], { radius: 9, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 })
        .bindTooltip('You are here (only on this device)').addTo(g)
      map.current?.flyTo([user.lat, user.lng], 11, { duration: 0.7 })
    }
  }, [user])

  const retry = () => { setTileState('loading'); tiles.current?.redraw() }

  return (
    <div className={`wk-map relative isolate overflow-hidden bg-[#E8EEEA] ${className}`}>
      <div ref={el} role="region" aria-label={label} className="h-full w-full" />
      {tileState === 'loading' && <p className="pointer-events-none absolute bottom-10 left-1/2 z-[500] -translate-x-1/2 rounded-full bg-white/95 px-3 py-1 text-xs text-ink-700 shadow" role="status">Loading map…</p>}
      {tileState === 'error' && (
        <div role="alert" className="absolute inset-x-3 top-3 z-[500] mx-auto max-w-md rounded-xl border border-[#DCE3DE] bg-white p-4 text-sm shadow-lg">
          <p className="font-semibold text-ink-900">We couldn’t load the map</p>
          <p className="mt-1 text-ink-600">The map service did not respond. Your filters are kept, and the list still works.</p>
          <button type="button" onClick={retry} className="mt-3 inline-flex min-h-10 items-center rounded-lg bg-[#0B5148] px-4 font-semibold text-white hover:bg-[#167C6A]">Try again</button>
        </div>
      )}
    </div>
  )
}
