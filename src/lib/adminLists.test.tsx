/** Phase 04: nothing that waits for an administrator may be hidden, and restoring access asks first. */
import { beforeEach, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const s = vi.hoisted(() => ({ log: [] as string[] }))
vi.mock('./supabase', () => ({ supabase: null, db: () => ({ from: (t: string) => { const q: Record<string, unknown> = { select: () => q, eq: () => q, order: (c: string, o: { ascending: boolean }) => { s.log.push(`${t} ${c} ${o.ascending ? 'asc' : 'desc'}`); return q }, limit: (n: number) => { s.log.push(`limit ${n}`); return q }, then: (r: (v: unknown) => void) => r({ data: [], error: null }) }; return q } }) }))

import { getAllComplaints, getAllFeedback, getOpportunitiesForModeration } from './platform'
import { getOrganizationsForReview } from './api'
import { ShowMore } from '../components/ShowMore'
import pages from '../pages/AdminPlatformPages.tsx?raw'
import orgs from '../pages/AdminPage.tsx?raw'

beforeEach(() => { s.log = [] })
it('waiting complaints and organizations come oldest first; finished ones newest first', async () => {
  for (const st of ['open', 'in_review', 'resolved', undefined] as const) await getAllComplaints(st)
  await getOrganizationsForReview('pending'); await getOrganizationsForReview('verified')
  expect(s.log.filter((x) => !x.startsWith('limit'))).toEqual(['complaints created_at asc', 'complaints created_at asc', 'complaints created_at desc', 'complaints created_at desc', 'organizations created_at asc', 'organizations created_at desc'])
})
it('longer lists can be loaded', async () => {
  await getAllComplaints('open', 300); await getAllFeedback(300); await getOpportunitiesForModeration('published', 500)
  expect(s.log.filter((x) => x.startsWith('limit'))).toEqual(['limit 300', 'limit 300', 'limit 500'])
  const html = (count: number | undefined, limit: number) => renderToStaticMarkup(<ShowMore count={count} limit={limit} onMore={() => undefined} />)
  expect(html(undefined, 100)).toBe(''); expect(html(99, 100)).toBe('')
  expect(html(100, 100)).toContain('Show more'); expect(html(1000, 1000)).toContain('Only the first 1000')
  expect(pages.match(/<ShowMore /g)).toHaveLength(3)
})
it('lifting a suspension and restoring feedback ask for confirmation', () => {
  expect(pages).not.toContain('onClick={() => susp.mutate(')
  expect(pages).not.toContain('onClick={() => mod.mutate(')
})
it('the counts are loaded again after every decision', () => {
  expect(pages.match(/invalidateQueries\(\{ queryKey: \['admin-overview'\] \}\)/g)).toHaveLength(4)
  expect(orgs).toContain("invalidateQueries({ queryKey: ['admin-overview'] })")
})
