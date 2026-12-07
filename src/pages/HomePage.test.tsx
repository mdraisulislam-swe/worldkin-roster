import { describe, expect, it, vi, beforeEach } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'

const auth = vi.hoisted(() => ({ value: { session: null as { user: { id: string } } | null } }))
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => auth.value }))
vi.mock('../lib/platform', async (orig) => {
  const actual = await orig<typeof import('../lib/platform')>()
  return {
    ...actual,
    getPlatformStats: vi.fn(async () => ({
      volunteers: 12, verified_organizations: 4, active_opportunities: 6, completed_events: 9, countries: 2, cities: 5, verified_hours: 140,
    })),
    listOrganizations: vi.fn(async () => ({ rows: [], total: 0, pageSize: 6 })),
    searchOpportunities: vi.fn(async () => ({ rows: [], total: 0, pageSize: 8 })),
  }
})
vi.mock('../lib/events', async (orig) => {
  const actual = await orig<typeof import('../lib/events')>()
  return { ...actual, getUpcomingEvents: vi.fn(async () => []) }
})
vi.mock('../lib/api', async (orig) => {
  const actual = await orig<typeof import('../lib/api')>()
  return { ...actual, getShiftAvailability: vi.fn(async () => []) }
})
vi.mock('../lib/featuredVideo', async (orig) => {
  const actual = await orig<typeof import('../lib/featuredVideo')>()
  return { ...actual, getFeaturedVideo: vi.fn(async () => null) }
})
vi.mock('../lib/partners', async (orig) => {
  const actual = await orig<typeof import('../lib/partners')>()
  return { ...actual, getPublicPartners: vi.fn(async () => []) }
})

import { HomePage } from './HomePage'
import { OpportunityCarousel } from '../components/OpportunityCarousel'
import { AppError } from '../lib/errors'
import { getUpcomingEvents } from '../lib/events'

function makeClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: Infinity } },
  })
}

const renderUi = (ui: ReactNode, qc = makeClient()) =>
  renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/']}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )

async function seedError(qc: QueryClient, key: unknown[], fn: () => Promise<unknown>) {
  await qc.fetchQuery({ queryKey: key, queryFn: fn }).catch(() => {})
}

describe('HomePage', () => {
  beforeEach(() => {
    auth.value = { session: null }
  })

  it('renders guest CTAs, separate Volunteer/Org journeys, cause filters, search form, and honest disabled-module copy', () => {
    const qc = makeClient()
    qc.setQueryData(['platform-stats'], {
      volunteers: 12, verified_organizations: 4, active_opportunities: 6, completed_events: 9, countries: 2, cities: 5, verified_hours: 140,
    })
    qc.setQueryData(['home', 'events'], [])
    qc.setQueryData(['home', 'orgs'], { rows: [], total: 0, pageSize: 6 })
    qc.setQueryData(['home', 'carousel'], [])
    qc.setQueryData(['featured-video'], null)

    const html = renderUi(<HomePage />, qc)
    expect(html.match(/<h1 /g)?.length).toBe(1)
    expect(html).toContain('Everyone is kin.')
    expect(html).toContain('href="/signup?as=volunteer"')
    expect(html).toContain('href="/signup?as=organization"')
    expect(html).not.toContain('href="/dashboard"')

    expect(html).toContain('role="search"')
    expect(html).toContain('aria-label="Find opportunities"')
    expect(html).toContain('href="/map"')
    expect(html).toContain('href="/explore?mode=remote"')
    expect(html).toContain('href="/explore?cause=food_security"')
    expect(html).toContain('For volunteers')
    expect(html).toContain('For organizations')
    expect(html).toContain('No events in the next 30 days')
    // Dec 2026 (owner decision): Stories & Insights replaced the homepage organizations list; /organizations is unchanged.
    expect(html).not.toContain('orgs-h')
    expect(html).toContain('href="/organizations"')

    // Disabled donor network shows no active /blood-donor link when DONOR_NETWORK_LIVE=false.
    expect(html).toContain('Not available yet')
    expect(html).not.toContain('href="/blood-donor"')
    expect(html).toContain('href="/emergency"')
    expect(html).toContain('href="/organizations"')
  })

  it('adapts hero CTAs for authenticated users without changing public discovery links', () => {
    auth.value = { session: { user: { id: 'u1' } } }
    const qc = makeClient()
    qc.setQueryData(['home', 'events'], [])
    qc.setQueryData(['home', 'orgs'], { rows: [], total: 0, pageSize: 6 })
    qc.setQueryData(['home', 'carousel'], [])

    const html = renderUi(<HomePage />, qc)
    expect(html).toContain('href="/dashboard"')
    expect(html).toContain('Open my workspace')
    expect(html).toContain('href="/explore"')
    expect(html).toContain('Browse opportunities')
    expect(html).not.toContain('href="/signup?as=volunteer"')
  })

  it('shows accessible ErrorState with Try again when events or orgs fail, and skips orphan events safely', async () => {
    const qc = makeClient()
    vi.mocked(getUpcomingEvents).mockRejectedValueOnce(new AppError('Network error', 'NETWORK', true))
    await seedError(qc, ['home', 'events'], () => getUpcomingEvents(0))
    qc.setQueryData(['home', 'carousel'], [])

    const htmlErr = renderUi(<HomePage />, qc)
    expect(htmlErr).toContain('Events could not be loaded')
    expect(htmlErr).not.toContain('Organizations could not be loaded')
    expect(htmlErr.match(/role="alert"/g)?.length).toBe(1)
    expect(htmlErr.match(/Try again/g)?.length).toBe(1)

    const qcOrphan = makeClient()
    qcOrphan.setQueryData(['home', 'events'], [{ id: 'ev-orphan', starts_at: '2026-12-20T09:00:00Z', ends_at: '2026-12-20T12:00:00Z', title: 'Orphan', opportunities: null }])
    qcOrphan.setQueryData(['home', 'orgs'], { rows: [], total: 0, pageSize: 6 })
    qcOrphan.setQueryData(['home', 'carousel'], [])
    const htmlOrphan = renderUi(<HomePage />, qcOrphan)
    expect(htmlOrphan).toContain('No events in the next 30 days')
  })
})

describe('OpportunityCarousel (K-1 CTA parity)', () => {
  const futureStart = '2099-05-01T09:00:00.000Z'
  const futureEnd = '2099-05-01T12:00:00.000Z'
  const baseOpp = {
    org_id: 'org-1', org_name: 'Harbor Aid', cause: 'community_development', mode: 'onsite',
    compensation_type: 'voluntary', city: 'Dhaka', country_code: 'BD', next_shift_at: futureStart,
  }

  it('renders open sign-up, waitlist-only, and non-link disabled Full button consistently with shift seats', () => {
    const qc = makeClient()
    qc.setQueryData(['home', 'carousel'], [
      { ...baseOpp, id: 'opp-open', title: 'Open Opp', selection_mode: 'open' },
      { ...baseOpp, id: 'opp-wait', title: 'Waitlist Opp', selection_mode: 'application' },
      { ...baseOpp, id: 'opp-full', title: 'Full Opp', selection_mode: 'open' },
    ])
    qc.setQueryData(['availability', 'opp-open'], [{ shift_id: 's1', title: 'S1', starts_at: futureStart, ends_at: futureEnd, status: 'scheduled', capacity: 5, confirmed: 2, waitlisted: 0, waitlist_limit: 2 }])
    qc.setQueryData(['availability', 'opp-wait'], [{ shift_id: 's2', title: 'S2', starts_at: futureStart, ends_at: futureEnd, status: 'scheduled', capacity: 4, confirmed: 4, waitlisted: 1, waitlist_limit: 3 }])
    qc.setQueryData(['availability', 'opp-full'], [{ shift_id: 's3', title: 'S3', starts_at: futureStart, ends_at: futureEnd, status: 'scheduled', capacity: 3, confirmed: 3, waitlisted: 2, waitlist_limit: 2 }])

    const html = renderUi(<OpportunityCarousel />, qc)
    expect(html).toContain('aria-label="Previous opportunities"')
    expect(html).toContain('aria-label="Next opportunities"')
    expect(html).toContain('href="/opportunities/opp-open"')
    expect(html).toContain('>Open sign-up</a>')
    expect(html).toContain('href="/opportunities/opp-wait"')
    expect(html).toContain('>Apply · waitlist only</a>')
    expect(html).toContain('aria-disabled="true">Full · no seats left</span>')
    expect(html).not.toContain('>Join waitlist</a>')
  })

  it('keeps the section with an honest empty state when no listing is published', () => {
    const qc = makeClient()
    qc.setQueryData(['home', 'carousel'], [])
    const html = renderUi(<OpportunityCarousel />, qc)
    expect(html).toContain('Opportunities near you')
    expect(html).toContain('No open opportunities right now')
    expect(html).toContain('href="/explore"')
    expect(html).not.toContain('href="/opportunities/')
  })
})
