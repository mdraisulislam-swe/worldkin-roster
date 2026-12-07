import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import type { ReactNode } from 'react'
import { ContactSection, EventsCarousel, FaqSection, HowItWorks, ImpactStats, StoriesSection, WhyChooseSection } from './HomeSections'
import { SUPPORT_EMAIL } from '../../lib/siteContent'
import { STORIES } from '../../lib/stories'
import type { PublicEvent } from '../../lib/events'
import { SAMPLE_STORIES } from '../../lib/stories.sample'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PartnerMarquee } from '../PartnerMarquee'
import type { Partner } from '../../lib/partners'

const html = (n: ReactNode) => renderToStaticMarkup(<MemoryRouter>{n}</MemoryRouter>)

describe('home refinement sections', () => {
  it('impact stats never show a made-up number while loading or after an error', () => {
    expect(html(<ImpactStats stats={undefined} pending error={false} note="n" />)).toContain('…')
    const err = html(<ImpactStats stats={undefined} pending={false} error note="including test and demo records" />)
    expect(err).toContain('—')
    expect(err).toContain('including test and demo records')
    for (const l of ['Volunteers', 'Organizations', 'Open opportunities', 'Verified hours']) expect(err).toContain(l)
  })

  it('how it works offers both journeys as tabs with the volunteer steps first', () => {
    const h = html(<HowItWorks />)
    expect(h).toContain('role="tablist"')
    expect(h).toContain('For organizations')
    for (const s of ['Discover', 'Participate', 'Create impact']) expect(h).toContain(s)
  })

  it('stories keep their section with an honest empty state until a real article is published', () => {
    expect(STORIES).toEqual([])
    const h = html(<StoriesSection stories={[]} />)
    expect(h).toContain('Stories &amp; Insights')
    expect(h).toContain('The first stories are on their way')
    expect(h).toContain('href="/media"')
    // Nothing invented: no story card, no article link, no demo badge.
    expect(h).not.toContain('<article')
    expect(h).not.toContain('Read article')
    expect(h).not.toContain('Demo article')
  })

  it('stories render the editorial layout from real-shaped data, sample fixtures stay labelled', () => {
    const real = SAMPLE_STORIES.map(({ sample: _s, ...r }) => ({ ...r, author: 'A. Author' }))
    const h = html(<StoriesSection stories={real} />)
    expect(h).toContain('Stories &amp; Insights')
    expect(h).not.toContain('From the journal')
    expect(h.match(/<article/g)?.length).toBe(3)
    expect(h).toContain('A. Author')
    expect(h).not.toContain('Sample content')
    const demo = html(<StoriesSection stories={SAMPLE_STORIES} />)
    expect(demo).toContain('Demo article — preview, not published')
    expect(demo).toContain('alt="People talking and tending plants')
    expect(demo).not.toMatch(/<a [^>]*>Read article/)
  })

  it('partner marquee hides without data and loops confirmed partners with one announced copy', () => {
    const wrap = (data: Partner[] | undefined) => {
      const qc = new QueryClient()
      if (data) qc.setQueryData(['partners'], data)
      return html(<QueryClientProvider client={qc}><PartnerMarquee /></QueryClientProvider>)
    }
    expect(wrap(undefined)).toBe('')
    const p = (i: number): Partner => ({ id: `p${i}`, name: `Fixture ${i}`, website_url: null, logo_url: `/fixture-${i}.png`, relationship: 'current', display_order: i, is_active: true, is_confirmed: true })
    const h = wrap([1, 2, 3, 4, 5].map(p))
    expect(h).toContain('Our partners &amp; collaborators')
    expect(h).toContain('wk-marquee')
    expect(h.match(/alt="Fixture 1"/g)?.length).toBe(1)
    expect(h).toContain('grayscale')
  })

  it('why-choose and FAQ use approved wording and no unimplemented claims', () => {
    const h = html(<><WhyChooseSection /><FaqSection /></>)
    expect(h).not.toMatch(/verified organizations/i)
    expect(h).not.toMatch(/\bfree\b|donat|blood|guarantee/i)
    expect(h).toContain('<details')
  })

  it('contact uses the official support address only', () => {
    const h = html(<ContactSection />)
    expect(h).toContain(`mailto:${SUPPORT_EMAIL}`)
    expect(h.match(/mailto:([^"]+)/g)?.every((m) => m === `mailto:${SUPPORT_EMAIL}`)).toBe(true)
  })

  it('event cards show real fields, total seats and an apply link', () => {
    const e = {
      id: 'e1', title: 'Shift', starts_at: '2026-12-20T09:00:00Z', ends_at: '2026-12-20T12:00:00Z', capacity: 12, opportunity_id: 'o1',
      opportunities: { id: 'o1', title: 'Food drive', description: '', cause: 'food_security', mode: 'in_person', city: 'Dhaka', country_code: 'BD',
        compensation_type: 'voluntary', selection_mode: 'open', org_id: 'g1', banner_url: null, organizations: { name: 'Org', status: 'verified' } },
    } as unknown as PublicEvent
    const qc = new QueryClient()
    qc.setQueryData(['availability', 'o1'], [{ shift_id: 'e1', title: null, starts_at: e.starts_at, ends_at: e.ends_at, status: 'scheduled', capacity: 12, confirmed: 5, waitlisted: 0, waitlist_limit: 0 }])
    const withQc = (n: ReactNode) => html(<QueryClientProvider client={qc}>{n}</QueryClientProvider>)
    const h = withQc(<EventsCarousel events={[e, { ...e, id: 'e2' }]} now={0} />)
    expect(h).toContain('7 available')
    expect(h).toContain('12 seats in total')
    expect(h).toContain('href="/events/e1"')
    expect(h).toContain('aria-label="Next event"')
    expect(h).toContain('Upcoming')
    // No uploaded banner: the licensed cause photo stands in, described, never claimed as this event.
    expect(h).toContain('src="/home/causes/food-security.webp"')
    expect(h).toContain('Apply as a volunteer')
    const withBanner = withQc(<EventsCarousel events={[{ ...e, opportunities: { ...e.opportunities!, banner_url: 'https://cdn.example/b.jpg' } }]} now={0} />)
    expect(withBanner).toContain('src="https://cdn.example/b.jpg"')
    expect(withBanner).not.toContain('/home/causes/')
    expect(h).not.toMatch(/applications?\b/i)
  })
})

describe('card photos', () => {
  it('match the title before the cause and avoid repeats within a list', async () => {
    const { pickCardPhotos } = await import('../../lib/causeImages')
    const m = pickCardPhotos([
      { id: 'a', cause: 'refugee_support', title: 'Remote hotline interpreters' },
      { id: 'b', cause: 'education', title: 'Reading club' },
      { id: 'c', cause: 'education', title: 'Homework help' },
      { id: 'd', cause: 'humanitarian', title: 'Winter Care Volunteer Drive' },
    ])
    expect(m.get('a')!.src).toContain('language-support')
    expect(m.get('b')!.src).not.toBe(m.get('c')!.src)
    expect(m.get('d')!.src).toContain('humanitarian')
  })
})
