import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'

// No network, no Supabase client, no Leaflet DOM: data layer and the map widget are mocked.
const auth = vi.hoisted(() => ({ value: {} as Record<string, unknown> }))
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => auth.value }))
vi.mock('../lib/platform', () => ({
  searchOpportunities: vi.fn(async () => ({ rows: [] })), listOrganizations: vi.fn(async () => ({ rows: [] })),
  ORG_TYPES: ['ngo'], ORG_TYPE_LABELS: { ngo: 'NGO' }, COMPENSATION_LABELS: { voluntary: 'Voluntary' },
}))
vi.mock('../lib/events', () => ({ getUpcomingEvents: vi.fn(async () => []) }))
vi.mock('../components/WorldMap', () => ({ WorldMap: ({ label }: { label: string }) => <div data-testid="map" aria-label={label} /> }))

import { EmergencyPage, MapPage } from './MapPages'

const render = (ui: ReactNode, path = '/') => renderToStaticMarkup(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter></QueryClientProvider>,
)
const member = (status: string, role = 'org_admin') => ({ org_id: 'o1', role, organization: { name: 'Org', slug: 'org', status } })


describe('EmergencyPage', () => {
  it('always states it is not an emergency service and is not switched on', () => {
    auth.value = { session: null, memberships: [] }
    const html = render(<EmergencyPage />)
    expect(html).toContain('not an emergency service')
    expect(html).toContain('not switched on')
    expect(html).toContain('Sign in as an organization')
    expect(html).not.toContain('Check request')
  })
  it('offers the request form only to admins or coordinators of a verified organization', () => {
    auth.value = { session: { user: { id: 'u' } }, memberships: [member('pending')] }
    expect(render(<EmergencyPage />)).not.toContain('Check request')
    auth.value = { session: { user: { id: 'u' } }, memberships: [member('verified', 'coordinator')] }
    const html = render(<EmergencyPage />)
    expect(html).toContain('Check request')
    expect(html).toContain('No live requests')
    expect(html).not.toMatch(/request (was|has been) sent/i)
  })
})

describe('MapPage', () => {
  it('renders the map, layers, search, filters and the location button without asking for location', () => {
    auth.value = { session: null, memberships: [] }
    const html = render(<MapPage />, '/map?country=BD&kind=event')
    expect(html).toContain('data-testid="map"')
    expect(html).toContain('Use my location')
    expect(html).toContain('Search a place, city or organization')
    expect(html).toContain('<option value="BD" selected="">Bangladesh</option>')
    expect(html).toMatch(/aria-pressed="true"[^>]*>Events</)
    expect(html).toContain('Loading places')
  })
  it('keeps the volunteer layer honest: off, nothing estimated', () => {
    auth.value = { session: null, memberships: [] }
    const html = render(<MapPage />, '/map?kind=volunteers')
    expect(html).toContain('Off until volunteers opt in')
    expect(html).toContain('Never public')
  })
})

describe('LocationPrivacyPage', () => {
  it('says sharing is off and not available, and never asks for location by itself', async () => {
    const { LocationPrivacyPage } = await import('./LocationPrivacyPage')
    const html = render(<LocationPrivacyPage />)
    expect(html).toContain('Off — nothing is shared')
    expect(html).toContain('Location sharing is not available yet')
    expect(html).toContain('Check browser setting')
    expect(html).not.toContain('Start sharing')
  })
})
