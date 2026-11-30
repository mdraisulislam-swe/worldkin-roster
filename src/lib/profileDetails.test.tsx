/** Profile details and donor choice. Switched off: no request. */
import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const calls = vi.hoisted(() => [] as string[])
vi.mock('./supabase', () => ({ supabase: null, db: () => { calls.push('db'); throw new Error('no network') } }))
vi.mock('../components/dialog', () => ({ useDialog: () => ({}) }))

import * as d from './profileDetails'
import { districtsOf, regionsOf } from './places'
import { ApplicantBackground, ProfileDetails } from '../components/ProfileDetails'
import profilePage from '../pages/ProfilePage.tsx?raw'
import orgPage from '../pages/OrgPlatformPages.tsx?raw'

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f }
const html = (el: React.ReactNode, key: unknown[], data: unknown) => { const qc = new QueryClient(); qc.setQueryData(key, data); return renderToStaticMarkup(<QueryClientProvider client={qc}>{el}</QueryClientProvider>) }

it('off until wk25 is applied', async () => {
  expect(d.PROFILE_V2_LIVE).toBe(false)
  for (const p of [d.getDetails('u'), d.saveDetails('u', d.EMPTY_DETAILS), d.setDonorAvailable(true), d.getApplicantBackground('a')]) await expect(p).rejects.toThrow(/Not available/)
  expect(calls).toEqual([])
  expect(profilePage).toMatch(/{PROFILE_V2_LIVE && <div[^>]*><ProfileDetails /); expect(orgPage).toContain('{PROFILE_V2_LIVE && <ApplicantBackground ')
  expect(profilePage).not.toContain('Country code')
})
it('Bangladesh: 8 divisions, 64 districts, each once; no list is invented for other countries', () => {
  const all = regionsOf('BD')!.flatMap((r) => districtsOf('BD', r.code)!)
  expect(regionsOf('BD')).toHaveLength(8); expect(all).toHaveLength(64)
  expect(all.map((x) => x.code).sort()).toEqual(Array.from({ length: 64 }, (_, i) => `BD-${String(i + 1).padStart(2, '0')}`))
  expect(new Set(all.map((x) => x.name)).size).toBe(64)
  expect(regionsOf('US')).toBeNull(); expect(districtsOf('US', 'x')).toBeNull(); expect(districtsOf('BD', 'nowhere')).toEqual([])
})
it('reading: fields that do not fit are cleared, and mismatched places are refused', () => {
  const r = d.readDetails(form({ employment_status: 'student', institution: ' College ', job_title: 'Old job', blood_group: 'AB-', region: 'BD-C', district: 'BD-13' }), 'BD')
  expect(r).toMatchObject({ ok: true, value: { institution: 'College', job_title: null, blood_group: 'AB-', region: 'BD-C', district: 'BD-13', show_background: 'private', show_blood_group: 'private' } })
  expect(d.readDetails(form({ region: 'BD-C', district: 'BD-60' }), 'BD').ok).toBe(false)
  expect(d.readDetails(form({ region: 'Texas' }), 'BD').ok).toBe(false)
  expect(d.readDetails(form({ area: 'Somewhere' }), 'US').ok).toBe(false)
  expect(d.readDetails(form({ blood_group: 'C+' }), 'US').ok).toBe(false)
  expect(d.readDetails(form({ region: 'Texas', show_blood_group: 'on' }), null)).toMatchObject({ ok: true, value: { region: null, show_blood_group: 'private' } })
  expect(d.readDetails(form({ employment_status: 'unemployed', workplace: 'x' }), 'US')).toMatchObject({ ok: true, value: { employment_status: 'unemployed', workplace: null } })
})
it('a blood group alone is not a donor choice; "unknown" or no region is not enough', () => {
  const full = { ...d.EMPTY_DETAILS, region: 'BD-C', district: 'BD-13', blood_group: 'O+' as const }
  expect(d.canBeDonor(full, 'BD')).toBe(true); expect(d.canBeDonor(full, null)).toBe(false)
  expect(d.canBeDonor({ ...full, blood_group: 'unknown' }, 'BD')).toBe(false); expect(d.canBeDonor({ ...full, district: null }, 'BD')).toBe(false); expect(d.canBeDonor(full, 'NP')).toBe(false)
  const h = html(<ProfileDetails userId="u" country="BD" />, ['profile-details', 'u'], { details: full, donor: false })
  expect(h).toContain('not available'); expect(h).toContain('does not make you a blood donor'); expect(h).toContain('Unknown / Not sure'); expect(h).toContain('not an emergency service')
})
it('staff see only what was chosen', () => {
  expect(html(<ApplicantBackground applicationId="a" />, ['applicant-background', 'a'], {})).toBe('')
  const h = html(<ApplicantBackground applicationId="a" />, ['applicant-background', 'a'], { employment_status: 'student', blood_group: 'O+' })
  expect(h).toContain('Student'); expect(h).toContain('not checked')
})
