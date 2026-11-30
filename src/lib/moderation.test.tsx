/** wk30 screens. Switched off: no request, and the moderation pages as before. */
import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const calls = vi.hoisted(() => [] as string[])
vi.mock('./supabase', () => ({ supabase: null, db: () => { calls.push('db'); throw new Error('no network') } }))

import { MODERATION_V2_LIVE, escalateModeration, escalationText, isInvolved } from './moderation'
import { toAppError } from './errors'
import { EscalateCase } from '../components/EscalateCase'
import { DialogProvider } from '../components/dialog'
import pages from '../pages/AdminPlatformPages.tsx?raw'
import part from '../components/EscalateCase.tsx?raw'
import platform from './platform.ts?raw'

it('off until wk30 is applied', async () => {
  expect(MODERATION_V2_LIVE).toBe(false)
  await expect(escalateModeration('complaint', 'c', 'A long enough note.')).rejects.toThrow(/Not available/)
  expect(calls).toEqual([])
  expect(isInvolved('me', new Set(['org']), { person: 'me', slug: 'org' })).toBe(false)
  expect(renderToStaticMarkup(<DialogProvider><EscalateCase kind="complaint" id="c" /></DialogProvider>)).not.toContain('independent')
})
it('identifiers for these screens are asked for only when they are on', () => {
  expect(platform).toContain("(MODERATION_V2_LIVE ? 'organizations(name, slug), opportunities(title, organizations(slug))' : 'organizations(name), opportunities(title)')")
  expect(platform).toContain("(MODERATION_V2_LIVE ? 'volunteer_id, organizations(name, slug)' : 'organizations(name)')")
})
it('every kind of case offers the request instead of the decision', () => {
  for (const k of ['complaint', 'listing', 'review']) expect(pages).toContain(`<EscalateCase kind="${k}"`)
  expect(pages.match(/isInvolved\(/g)).toHaveLength(3)
  expect(part).toContain('if (busy.current) return')
})
it('the answer says what happens next', () => {
  expect(escalationText({ replayed: false, independent_admins: 2 })).toBe('Independent decision requested. 2 independent administrators can decide.')
  expect(escalationText({ replayed: false, independent_admins: 0 })).toMatch(/stays pending; ask the platform owner/)
  expect(escalationText({ replayed: true, independent_admins: 1 })).toMatch(/^This case was already escalated\. 1 independent administrator can/)
  expect(toAppError({ message: 'WK_MODERATION_CONFLICT' }).message).toMatch(/another administrator must decide/)
})
