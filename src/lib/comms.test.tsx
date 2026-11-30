/** Batch C. Switched off: no request. */
import { expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => [] as string[])
vi.mock('./supabase', () => ({ supabase: null, db: () => { calls.push('db'); throw new Error('no network') } }))

import * as comms from './comms'
import volunteerPage from '../pages/VolunteerPages.tsx?raw'
import editorPage from '../pages/OpportunityEditorPage.tsx?raw'
import orgPage from '../pages/OrgPage.tsx?raw'

it('off until wk27 is applied', async () => {
  expect(comms.COMMS_V2_LIVE).toBe(false)
  for (const p of [comms.sendAnnouncement('o', 't', 'b'), comms.getOrgReport('o', 'a', 'b'), comms.getMuted('u'), comms.saveMuted('u', [])]) await expect(p).rejects.toThrow(/Not available/)
  expect(calls).toEqual([])
  expect(volunteerPage).toContain('{COMMS_V2_LIVE && <NotificationPreferences '); expect(editorPage).toContain('{COMMS_V2_LIVE && '); expect(orgPage).toContain('{COMMS_V2_LIVE && <OrgReport ')
})
it('important notices cannot be muted', () => {
  for (const k of ['offer_new', 'offer_revoked', 'signup_cancelled', 'account_status', 'complaint_update', 'org_status']) expect(Object.keys(comms.MUTABLE_KINDS)).not.toContain(k)
})
it('announcement and period rules', () => {
  expect(comms.announcementProblems('Title', 'Long enough body')).toEqual({})
  expect(Object.keys(comms.announcementProblems('x', 'short')).sort()).toEqual(['body', 'title'])
  expect(comms.announcementProblems('Title', 'see www.evil.example now').body).toMatch(/Links/)
  expect(comms.periodProblem('2026-01-01', '2026-12-31')).toBeNull()
  for (const [a, b] of [['2026-02-01', '2026-01-01'], ['2025-01-01', '2026-12-31'], ['', '2026-01-01']]) expect(comms.periodProblem(a, b)).toBeTruthy()
})
it('the report has no formula', () => {
  expect(comms.reportCsv([{ opportunity_id: 'o', title: '=cmd', shifts_held: 1, volunteers: 2, sessions: 3, verified_hours: 4.5, no_shows: 0 }], '2026-01-01', '2026-02-01')).toBe("Verified results 2026-01-01 to 2026-02-01\r\nOpportunity,Shifts held,Volunteers,Verified sessions,Verified hours,No-shows\r\n'=cmd,1,2,3,4.5,0\r\n")
})
it('the complaint form keeps its text until the server accepted it', () => {
  expect(volunteerPage).not.toMatch(/submit\.mutate\(\{ subject, description \}\); e\.currentTarget\.reset\(\)/)
  expect(volunteerPage).toContain('submit.mutate({ subject, description }, { onSuccess: () => form.reset() })')
})
