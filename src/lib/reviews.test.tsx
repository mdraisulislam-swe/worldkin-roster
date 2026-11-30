/** Phase 3: private reviews. Switched off: the words and requests stay as they are. */
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const calls = vi.hoisted(() => [] as string[])
vi.mock('./supabase', () => ({ supabase: null, db: () => { calls.push('db'); throw new Error('no network') } }))

import { REVIEWS_V2_LIVE, getOrgRating, reviewText, toOrgRating } from './reviews'
import { OrgRatingSummary } from '../components/OrgRatingSummary'
import publicPage from '../pages/OrganizationsPages.tsx?raw'
import orgPage from '../pages/OrgPage.tsx?raw'
import volunteerPage from '../pages/VolunteerPages.tsx?raw'

it('off until wk23 is applied: no request, and no promise of privacy', async () => {
  expect(REVIEWS_V2_LIVE).toBe(false)
  expect(await getOrgRating('o')).toBeNull(); expect(calls).toEqual([])
  expect(reviewText().comment).toContain('public'); expect(reviewText().done).toContain('published')
  expect(reviewText(true).comment).toContain('private'); expect(reviewText(true).hint).toContain('neither your comment nor your name')
})

it('a rating is shown only when it is complete and plausible', () => {
  expect(toOrgRating({ average: 4.2, reviewers: 10 })).toEqual({ average: 4.2, reviewers: 10 })
  for (const bad of [null, undefined, {}, { average: null, reviewers: 0 }, { average: 4, reviewers: 4 }, { average: 'x', reviewers: 9 }, { average: 0, reviewers: 9 }, { average: 6, reviewers: 9 }, { average: 4, reviewers: 5.5 }]) expect(toOrgRating(bad)).toBeNull()
})

describe('summary', () => {
  const html = (data: unknown) => { const qc = new QueryClient(); qc.setQueryData(['org-rating', 'o'], data); return renderToStaticMarkup(<QueryClientProvider client={qc}><OrgRatingSummary orgId="o" /></QueryClientProvider>) }
  it('average, or why there is none', () => {
    expect(html({ average: 4.2, reviewers: 10 })).toContain('Average 4.2 out of 5 from 10 volunteers')
    expect(html(null)).toContain('at least 5 volunteers'); expect(html(null)).not.toContain('Average 0')
  })
})

it('with the switch on, pages do not request comments', () => {
  for (const p of [publicPage, orgPage]) { expect(p).toContain('enabled: !REVIEWS_V2_LIVE'); expect(p).toContain('<OrgRatingSummary') }
  expect(volunteerPage).not.toContain('Publish feedback')
  expect(volunteerPage).toContain('reviewText()')
})
