/** Phase 4: shared records, export, public checks. Switched off: no request. */
import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const calls = vi.hoisted(() => [] as string[])
vi.mock('./supabase', () => ({ supabase: null, db: () => { calls.push('db'); throw new Error('no network') } }))

import * as records from './records'
import { SharedRecordView } from '../pages/RecordCheckPage'
import { robotsFor } from './seo'
import recordPage from '../pages/RecordPage.tsx?raw'
import volunteerPage from '../pages/VolunteerPages.tsx?raw'
import orgPage from '../pages/OrganizationsPages.tsx?raw'

const T = 'a'.repeat(32) + '0'.repeat(32)
it('off until wk24 is applied', async () => {
  expect(records.RECORDS_V2_LIVE).toBe(false)
  for (const p of [records.createShare(null, 30), records.revokeShare('x'), records.getSharedRecord(T), records.getPublicChecks('o')]) await expect(p).rejects.toThrow(/Not available/)
  expect(await records.getMyShares('u')).toEqual([]); expect(calls).toEqual([])
  expect(recordPage).toContain('{RECORDS_V2_LIVE && <RecordShare '); expect(volunteerPage).toContain('{RECORDS_V2_LIVE && <RecordShare '); expect(orgPage).toContain('{RECORDS_V2_LIVE && ')
})
it('the secret is in the fragment, and only a well-formed one is used', () => {
  const u = records.shareUrl('https://x.example', T)
  expect(new URL(u).pathname).toBe('/record-check'); expect(new URL(u).search).toBe(''); expect(records.readShareToken(new URL(u).hash)).toBe(T)
  for (const bad of ['', '#', '#abc', `#${T}0`, `#${T.toUpperCase()}`, '#access_token=x']) expect(records.readShareToken(bad)).toBeNull()
  expect(robotsFor('/record-check')).toBe('noindex, nofollow')
})
it('export: quoted, and no formula runs in a spreadsheet', () => {
  expect(records.recordCsv([{ date: '2026-11-30', opportunity: 'A "big", day', organization: '=HYPERLINK("x")', hours: 2.5 }])).toBe('Date,Opportunity,Organization,Verified hours\r\n2026-11-30,"A ""big"", day","\'=HYPERLINK(""x"")",2.5\r\n')
  for (const c of ['+1', '-1', '@x', '\tx']) expect(records.csvCell(c)).toMatch(/^"?'/)
})
it('a shared record, or a clear "nothing"', () => {
  expect(renderToStaticMarkup(<SharedRecordView record={null} />)).toContain('does not confirm a record')
  const h = renderToStaticMarkup(<SharedRecordView record={{ kind: 'certificate', name: 'Person', hours: 2, checked_at: '2026-11-30T00:00:00Z', entries: [{ date: '2026-11-01', hours: 2, opportunity: 'Role', cause: 'health', organization: 'Org', skills: ['first aid'] }] }} />)
  expect(h).toContain('Role'); expect(h).toContain('has not checked the person’s identity')
})
it('every public check says what it does not mean', () => expect(Object.values(records.CHECK_LIMITS).every((t) => /not/.test(t))).toBe(true))
