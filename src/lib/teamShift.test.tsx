/** Phase 1 close-out: roles, leaving, shift editing. No network; switched-off features must make no request. */
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const fake = vi.hoisted(() => ({ calls: [] as string[], rows: [{ id: 's' }] as unknown[], error: null as unknown, count: 0 as number | null }))
vi.mock('./supabase', () => ({ supabase: null, db: () => ({
  rpc: async (fn: string) => { fake.calls.push(`rpc ${fn}`); return { data: null, error: null } },
  from: (t: string) => ({
    update: (v: object) => ({ eq: () => ({ select: async () => { fake.calls.push(`update ${t} ${Object.keys(v).sort().join()}`); return { data: fake.error ? null : fake.rows, error: fake.error } } }) }),
    select: () => ({ eq: () => ({ eq: () => ({ gt: async () => ({ count: fake.count, error: fake.error }) }) }) }),
  }),
}) }))
vi.mock('../auth/AuthProvider', () => ({ useAuth: () => ({ refresh: async () => {}, memberships: [{ org_id: 'o', role: 'coordinator', organization: { name: 'Org', slug: 'org', status: 'verified' } }] }) }))
vi.mock('../components/dialog', () => ({ useDialog: () => ({ confirm: async () => true }) }))

import { TEAM_ROLES_LIVE, leaveOrganization, otherRole, setMemberRole } from './team'
import { readShiftEdit, timeLock } from './shiftEdit'
import { countOpenOffers, updateShift } from './api'
import { toLocalInput } from './format'
import { MyOrgsPage } from '../pages/OrgListPages'
import { ShiftEditCard } from '../components/ShiftEditCard'
import shell from '../components/layout/AppShell.tsx?raw'

const hours = (h: number) => new Date(Math.floor(Date.now() / 60_000) * 60_000 + h * 3_600_000).toISOString()
const shift = { id: 's', title: 'Morning', starts_at: hours(48), ends_at: hours(50), waitlist_limit: 5 }
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries({ title: 'Morning', starts_at: toLocalInput(shift.starts_at), ends_at: toLocalInput(shift.ends_at), waitlist_limit: '5', ...o })) f.set(k, v); return f }

describe('roles and leaving are off until wk20 is applied', () => {
  it('no button and no request', async () => {
    expect(TEAM_ROLES_LIVE).toBe(false)
    expect(renderToStaticMarkup(<MemoryRouter><MyOrgsPage /></MemoryRouter>)).not.toContain('Leave')
    await expect(setMemberRole('o', 'u', 'org_admin')).rejects.toThrow(/Not available/)
    await expect(leaveOrganization('o')).rejects.toThrow(/Not available/)
    expect(fake.calls).toEqual([])
    expect(otherRole('org_admin')).toBe('coordinator'); expect(otherRole('coordinator')).toBe('org_admin')
  })
})

describe('when a shift time may change', () => {
  it('only when nobody has or is deciding about a place; unknown keeps it closed', () => {
    expect(timeLock(0, 0, false)).toBeNull()
    for (const t of [timeLock(1, 0, false), timeLock(0, 1, false), timeLock(null, 0, false), timeLock(0, null, false), timeLock(0, 0, true)]) expect(t).toBeTruthy()
  })
  it('an unchanged time is not sent', () => {
    expect(readShiftEdit(form({ title: ' Evening ' }), shift, false)).toEqual({ ok: true, value: { title: 'Evening', waitlist_limit: 5 } })
    expect(readShiftEdit(form({ title: '' }), shift, false)).toEqual({ ok: true, value: { title: null, waitlist_limit: 5 } })
  })
  it('a moved time is sent; the unmoved end keeps its exact value', () => {
    const r = readShiftEdit(form({ starts_at: toLocalInput(hours(49)) }), shift, false)
    expect(r).toEqual({ ok: true, value: { title: 'Morning', waitlist_limit: 5, starts_at: hours(49), ends_at: shift.ends_at } })
  })
  it('a locked time is never sent, whatever the form says', () => {
    const r = readShiftEdit(form({ starts_at: toLocalInput(hours(90)), ends_at: toLocalInput(hours(91)) }), shift, true)
    expect(r).toEqual({ ok: true, value: { title: 'Morning', waitlist_limit: 5 } })
  })
  it('invalid values are refused', () => {
    for (const bad of [{ starts_at: toLocalInput(hours(-2)) }, { ends_at: toLocalInput(hours(47)) }, { ends_at: toLocalInput(hours(80)) }, { starts_at: '' }, { waitlist_limit: '' }, { waitlist_limit: '-1' }, { waitlist_limit: '1.5' }, { waitlist_limit: '501' }, { title: 'x'.repeat(121) }] as Record<string, string>[]) expect(readShiftEdit(form(bad), shift, false).ok).toBe(false)
  })
  it('a refused save is an error, and a failed offer count is not zero', async () => {
    fake.rows = []
    await expect(updateShift('s', { title: null, waitlist_limit: 1 })).rejects.toThrow(/not saved/)
    fake.rows = [{ id: 's' }]
    await expect(updateShift('s', { title: null, waitlist_limit: 1 })).resolves.toBeUndefined()
    fake.count = null
    await expect(countOpenOffers('s')).rejects.toBeInstanceOf(Error)
    fake.count = 2
    expect(await countOpenOffers('s')).toBe(2)
  })
  it('the form starts with the time closed until the checks are done', () => {
    const html = renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}><ShiftEditCard shift={shift} signups={0} onSaved={() => {}} /></QueryClientProvider>)
    expect(html).toContain('Checking whether the time can still change')
    expect(html.match(/type="datetime-local"[^>]*disabled|disabled[^>]*type="datetime-local"/g)).toHaveLength(2)
  })
})

it('the signed-in header uses the menu button below xl (no tablet overflow)', () => {
  const header = shell.slice(shell.indexOf('{!workspace && session &&'), shell.indexOf('{!workspace && !session &&'))
  expect(header).not.toContain('md:')
  expect(header.match(/xl:(flex|hidden)/g)).toHaveLength(4)
})
