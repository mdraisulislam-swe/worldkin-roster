/** Saved data must survive a failed load or a second person (Phase 02: A-1, B-1; Phase 03: D04). */
import { beforeEach, expect, it, vi } from 'vitest'

type Row = { org_id: string; verification_docs: string[]; updated_at: string }
const s = vi.hoisted(() => ({ row: null as Row | null, version: 1, sent: [] as unknown[], afterRead: [] as (() => void)[], deny: false, error: null as null | { code: string; message: string } }))
/** Fake table with the behaviour of Postgres: filters are checked when the write happens. */
vi.mock('./supabase', () => ({ supabase: null, db: () => ({ from: () => ({
  select: () => ({ eq: () => ({ limit: async () => { const data = s.row ? [structuredClone(s.row)] : []; s.afterRead.shift()?.(); return { data, error: null } } }) }),
  update: (v: Partial<Row>) => {
    s.sent.push(v)
    const f: Record<string, unknown> = {}
    const q = { eq: (k: string, x: unknown) => { f[k] = x; return q }, select: async () => {
      if (s.error) return { data: null, error: s.error }
      const r = s.row
      if (!r || s.deny || !Object.entries(f).every(([k, x]) => r[k as keyof Row] === x)) return { data: [], error: null }
      s.row = { ...r, ...v, updated_at: `t${++s.version}` }
      return { data: [{ org_id: 'o' }], error: null }
    } }
    return q
  },
  insert: (v: Row) => ({ select: async () => { if (s.row) return { data: null, error: { code: '23505', message: 'duplicate' } }; s.row = { ...v, updated_at: `t${++s.version}` }; return { data: [{}], error: null } } }),
}) }) }))

import { addVerificationDoc, saveOrgPrivate } from './platform'
import profile from '../pages/ProfilePage.tsx?raw'
import org from '../pages/OrgPlatformPages.tsx?raw'

const other = (doc: string) => () => { s.row = { org_id: 'o', verification_docs: [...(s.row?.verification_docs ?? []), doc], updated_at: `t${++s.version}` } }
beforeEach(() => { s.row = { org_id: 'o', verification_docs: ['o/a'], updated_at: 't1' }; s.sent = []; s.afterRead = []; s.deny = false; s.error = null })

it('the forms are not shown after a failed first load', () => {
  expect(profile).toContain('if (phone.isLoadingError) return <ErrorState')
  expect(org).toContain('if (priv.isLoadingError) return <ErrorState')
})
it('saving the details never sends the document list', async () => {
  const details = org.slice(org.indexOf('await saveOrgPrivate(orgId, { address'))
  expect(details.slice(0, details.indexOf('})'))).not.toContain('verification_docs')
  expect(org).toContain('await addVerificationDoc(orgId, path)')
  await saveOrgPrivate('o', { address: 'x' })
  expect(s.sent).toEqual([{ address: 'x' }])
})
it('D04: a document added by someone else at the same moment is kept', async () => {
  s.afterRead = [other('o/b')]
  await addVerificationDoc('o', 'o/c')
  expect(s.row!.verification_docs).toEqual(['o/a', 'o/b', 'o/c'])
})
it('D04: two uploads at once both stay', async () => {
  await Promise.all([addVerificationDoc('o', 'o/b'), addVerificationDoc('o', 'o/c')])
  expect([...s.row!.verification_docs].sort()).toEqual(['o/a', 'o/b', 'o/c'])
})
it('D04: the first document, also when someone creates the row first', async () => {
  s.row = null
  await addVerificationDoc('o', 'o/a')
  expect(s.row!.verification_docs).toEqual(['o/a'])
  s.row = null; s.afterRead = [other('o/x')]
  await addVerificationDoc('o', 'o/b')
  expect(s.row!.verification_docs).toEqual(['o/x', 'o/b'])
})
it('D04: the limit of five holds when others fill the list', async () => {
  s.row!.verification_docs = ['1', '2', '3', '4']; s.afterRead = [other('5')]
  await expect(addVerificationDoc('o', '6')).rejects.toThrow(/At most 5/)
  expect(s.row!.verification_docs).toEqual(['1', '2', '3', '4', '5'])
})
it('D04: refused, failed and endless changes are reported, not hidden', async () => {
  s.deny = true
  await expect(addVerificationDoc('o', 'o/b')).rejects.toThrow(/not saved/)
  s.deny = false; s.error = { code: '42501', message: 'x' }
  await expect(addVerificationDoc('o', 'o/b')).rejects.toThrow(/permission/)
  s.error = null; s.row!.verification_docs = []; s.afterRead = [other('1'), other('2'), other('3'), other('4')]
  await expect(addVerificationDoc('o', 'o/b')).rejects.toThrow(/not saved/)
  expect(s.row!.verification_docs).not.toContain('o/b')
})
