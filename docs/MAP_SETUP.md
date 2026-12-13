# Map — provider, configuration and privacy

## Provider
The map is Leaflet 1.9 with `leaflet.markercluster`, drawing raster tiles. No Google Maps key, billing account or
project exists for Worldkin, so Google Maps Platform is **not** connected. Nothing in the app pretends it is.

| Need | How it works today |
|---|---|
| Tiles, zoom, pan | Leaflet + tile URL below (default: OpenStreetMap standard tiles, attribution shown) |
| Markers, clusters | Shapes per kind; clusters zoom in on click |
| Place search / geocoding | Built-in gazetteer of city and country centres (`src/lib/geo.ts`) — no external geocoder, no data sent |
| Current location | Browser Geolocation, only after the visitor presses "Use my location" and confirms; stays on the device |
| Directions | Opens Google Maps directions to the **city/area centre** in a new tab (a public link, no API key) |

### Production tiles (action needed before heavy traffic)
OpenStreetMap's tile servers allow light use only. Before launch, pick a licensed provider (e.g. MapTiler, Stadia Maps,
Thunderforest or Mapbox raster tiles) and set, in Vercel → Project → Environment Variables:

- `VITE_MAP_TILE_URL` — e.g. `https://api.maptiler.com/maps/streets-v2/{z}/{x}/{y}.png?key=YOUR_PUBLIC_KEY`
- `VITE_MAP_TILE_ATTRIBUTION` — the provider's required attribution HTML

Then add the provider's tile host to `img-src` in `vercel.json` (CSP). Restrict the key to the Worldkin domains in the
provider's dashboard. Tile keys are public by design; never put a secret or server key in a `VITE_` variable.

### Switching to Google Maps later (optional)
1. Create a Google Cloud project with billing; enable Maps JavaScript API (and Places/Geocoding if needed).
2. Create a browser key restricted by HTTP referrer to the Worldkin domains and to those APIs only.
3. Add `VITE_GOOGLE_MAPS_KEY`, extend the CSP (`script-src`, `img-src`, `connect-src` for `*.googleapis.com`, `*.gstatic.com`).
4. Replace the tile layer in `src/components/WorldMap.tsx`; the page talks to the map only through its props.

## What the map shows (all public, RLS-filtered data)
- Published opportunities (on-site and hybrid), scheduled events of public opportunities, approved organizations.
- Pins sit at the city centre (or country centre if the city is not recognised) — never a street address.
- Remote listings are counted and linked to Discover, never placed. Demo records carry a Demo badge.

## Volunteer location — privacy first
- Today: **no volunteer location is collected, stored or shown.** The Volunteers layer and the privacy center
  (`/map/privacy`) say so. `SHARING_LIVE = false` in `src/lib/locationSharing.ts`.
- Proposed backend: `supabase/proposals/wk32_location_sharing.sql` (**not applied**; needs approval). It enforces opt-in
  shares with a 1/4/8/24 h timer, area-only public counts (≥ 5 per ~5 km area), exact position only for an active shift
  and only to that organization, pause/stop/expiry that clear coordinates, and RLS with no direct writes.
- After approval: apply on a branch, run advisors and tests, generate types, then build the sharing bar and switch
  `SHARING_LIVE` on.
