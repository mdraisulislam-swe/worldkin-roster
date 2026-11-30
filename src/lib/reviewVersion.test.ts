/** wk31 screen. Switched off: the review page calls the existing function as before. */
import { expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => [] as string[])
vi.mock('./supabase', () => ({ supabase: null, db: () => { calls.push('db'); throw new Error('no network') } }))

import { REVIEW_V2_LIVE, reviewAsSeen, seenVersion } from './reviewVersion'
import { toAppError } from './errors'
import page from '../pages/AdminPage.tsx?raw'

it('off until wk31 is applied', async () => {
  expect(REVIEW_V2_LIVE).toBe(false)
  await expect(reviewAsSeen('o', 'verified', undefined, { org: 'a', priv: null })).rejects.toThrow(/Not available/)
  expect(calls).toEqual([])
  expect(page).toContain('else await reviewOrganization(v.orgId, v.decision, v.reason)')
})
it('nothing counts as read before both parts are loaded; times are not changed', () => {
  const t = '2026-11-30T09:15:00.123456+00:00'
  expect(seenVersion(t, undefined)).toBeNull()
  expect(seenVersion(undefined, null)).toBeNull()
  expect(seenVersion(t, {})).toBeNull()
  expect(seenVersion(t, null)).toEqual({ org: t, priv: null })
  expect(seenVersion(t, { updated_at: t })).toEqual({ org: t, priv: t })
})
it('the version is taken before the confirmation, and a change reloads both parts', () => {
  expect(page.indexOf('seenVersion(o.updated_at')).toBeLessThan(page.indexOf('await dialog.prompt('))
  expect(page).toMatch(/WK_REVIEW_CHANGED'\) \{ void qc\.invalidateQueries\(\{ queryKey: \['admin-orgs'\] \}\); void qc\.invalidateQueries\(\{ queryKey: \['org-private', v\.orgId\] \}\)/)
  expect(toAppError({ message: 'WK_REVIEW_CHANGED' }).message).toMatch(/read them before you decide/)
})
