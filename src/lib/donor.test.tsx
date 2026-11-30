/** Donor counts and requests. Switched off: no request. */
import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const calls = vi.hoisted(() => [] as string[])
vi.mock('./supabase', () => ({ supabase: null, db: () => { calls.push('db'); throw new Error('no network') } }))

import * as donor from './donor'
import { DonorPage } from '../pages/DonorPage'
import { VOLUNTEER_NAV } from './nav'

it('off: no request, no navigation, and the safety text is always there', async () => {
  expect(donor.DONOR_V2_LIVE).toBe(false)
  for (const p of [donor.getDonorCount('O+', 'BD-13'), donor.createDonorRequest('O+', 'BD-13', 'n', 'd'), donor.respondDonorRequest('r', true, 'c'), donor.closeDonorRequest('r'), donor.getDonorInbox(), donor.getDonorContacts('r')]) await expect(p).rejects.toThrow(/Not available/)
  expect(await donor.getOpenRequest('u')).toBeNull(); expect(calls).toEqual([])
  const h = renderToStaticMarkup(<DonorPage />)
  expect(h).toContain('Not available yet'); expect(h).toContain('not an emergency service'); expect(h).toContain('a medical professional decides')
  expect(VOLUNTEER_NAV.map((n) => n.to)).not.toContain('/me/donor')
})
it('64 districts; unknown is not a group to ask for', () => {
  expect(donor.DONOR_DISTRICTS).toHaveLength(64); expect(donor.districtName('BD-13')).toBe('Dhaka'); expect(donor.districtName('x')).toBe('x')
  expect(donor.DONOR_GROUPS as readonly string[]).not.toContain('unknown')
})
it('dates follow the Bangladesh calendar', () => {
  const now = Date.UTC(2026, 10, 30, 20) // 2 am on 1 December in Dhaka
  expect(donor.dhakaDate(now)).toBe('2026-12-01'); expect(donor.dhakaDate(now, 14)).toBe('2026-12-15')
  const ok = 'Needed at a hospital'
  expect(donor.requestProblem(ok, '2026-12-01', now)).toBeNull(); expect(donor.requestProblem(ok, '2026-12-15', now)).toBeNull()
  for (const d of ['', '2026-11-30', '2026-12-16']) expect(donor.requestProblem(ok, d, now)).toBeTruthy()
  expect(donor.requestProblem('short', '2026-12-01', now)).toBeTruthy(); expect(donor.contactProblem('1234')).toBeTruthy(); expect(donor.contactProblem('01700000000')).toBeNull()
})
