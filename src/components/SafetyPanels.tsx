import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { toAppError } from '../lib/errors'
import { formatDateTime } from '../lib/format'
import {
  APPEAL_KINDS, REPORT_CATEGORIES, appealOptions, getMyAppeals, getMyHiddenFeedback, getMyOrgBlocks, getMyReports, getVolunteerBlocks,
  lengthProblem, setOrgBlock, setVolunteerBlock, submitAppeal, submitPersonReport, type ReportCategory,
} from '../lib/safety'
import { Alert, Button, Card, ErrorState, LoadingState, Select, StatusBadge, TextArea } from './ui'
import { useDialog } from './dialog'

type Notice = { tone: 'success' | 'error'; text: string } | null

/** Runs one action at a time; success is shown only after the server accepted it. */
function useAction() {
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice>(null)
  async function run(what: string, done: string, work: () => Promise<unknown>): Promise<boolean> {
    if (busy) return false
    setBusy(what); setNotice(null)
    try { await work(); setNotice({ tone: 'success', text: done }); return true }
    catch (err) { setNotice({ tone: 'error', text: toAppError(err).message }); return false }
    finally { setBusy(null) }
  }
  return { busy, notice, setNotice, run }
}
const NoticeLine = ({ notice }: { notice: Notice }) => <div aria-live="polite" className="empty:hidden">{notice && <Alert tone={notice.tone}>{notice.text}</Alert>}</div>

/** The person's own appeals, reports and blocked organizations (on the private complaints page). */
export function MySafety() {
  const { session, profile, memberships } = useAuth()
  const uid = session!.user.id
  const qc = useQueryClient()
  const appeals = useQuery({ queryKey: ['my-appeals', uid], queryFn: () => getMyAppeals(uid) })
  const reports = useQuery({ queryKey: ['my-person-reports', uid], queryFn: () => getMyReports(uid) })
  const blocks = useQuery({ queryKey: ['my-org-blocks', uid], queryFn: () => getMyOrgBlocks(uid) })
  const hidden = useQuery({ queryKey: ['my-hidden-feedback', uid], queryFn: () => getMyHiddenFeedback(uid) })
  const { busy, notice, run } = useAction()
  const [error, setError] = useState<string>()
  if (appeals.isPending || reports.isPending || blocks.isPending || hidden.isPending) return <LoadingState label="Loading appeals and blocks" />
  const failed = [appeals, reports, blocks, hidden].find((q) => q.isError)
  if (failed || !appeals.data || !reports.data || !blocks.data || !hidden.data) return <ErrorState message={toAppError(failed?.error).message} onRetry={() => { void appeals.refetch(); void reports.refetch(); void blocks.refetch(); void hidden.refetch() }} />
  const open = new Set(appeals.data.filter((a) => a.status === 'open').map((a) => `${a.kind}:${a.target_id}`))
  const options = appealOptions({ userId: uid, suspendedAt: (profile as { suspended_at?: string | null } | null)?.suspended_at, orgs: memberships, hiddenFeedback: hidden.data }).filter((o) => !open.has(`${o.kind}:${o.target}`))

  async function onAppeal(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget, f = new FormData(form)
    const statement = String(f.get('statement') ?? ''), choice = options[Number(f.get('choice') ?? 0)]
    const problem = lengthProblem(statement, 20, 2000)
    setError(problem ?? undefined)
    if (problem || !choice) return
    if (await run('appeal', 'Appeal sent. You will be notified of the answer.', () => submitAppeal(choice.kind, choice.target, statement.trim()))) {
      form.reset(); void qc.invalidateQueries({ queryKey: ['my-appeals', uid] })
    }
  }

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-2">
      <Card>
        <h2 className="mb-3 font-semibold">Appeals</h2>
        <NoticeLine notice={notice} />
        {options.length > 0 && (
          <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => void onAppeal(e)} noValidate>
            <Select label="Decision" name="choice" options={options.map((o, i) => ({ value: String(i), label: o.label }))} />
            <TextArea label="Why should it be changed?" name="statement" maxLength={2000} error={error} hint="One appeal for each decision. Only Worldkin administrators read it." />
            <div><Button type="submit" busy={busy === 'appeal'} disabled={!!busy}>Send appeal</Button></div>
          </form>
        )}
        {appeals.data.length === 0 && options.length === 0 && <p className="text-sm text-ink-500">There is no decision to appeal.</p>}
        <ul className="mt-3 flex flex-col gap-3">
          {appeals.data.map((a) => (
            <li key={a.id} className="text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2"><strong>{APPEAL_KINDS[a.kind]}</strong><StatusBadge status={a.status} /></div>
              <p className="text-xs text-ink-500">{formatDateTime(a.created_at)}</p>
              {a.answer && <p className="mt-1 break-words rounded-md bg-brand-50 p-2"><span className="font-medium">Answer:</span> {a.answer}</p>}
            </li>
          ))}
        </ul>
      </Card>
      <div className="flex flex-col gap-6">
        <Card>
          <h2 className="mb-3 font-semibold">Organizations that cannot send you offers</h2>
          {blocks.data.length === 0 ? <p className="text-sm text-ink-500">None. You can stop offers on an organization’s page.</p> : (
            <ul className="flex flex-col gap-2 text-sm">
              {blocks.data.map((b) => (
                <li key={b.org_id} className="flex flex-wrap items-center justify-between gap-2">
                  {b.organizations ? <Link className="hover:underline" to={`/organizations/${b.organizations.slug}`}>{b.organizations.name}</Link> : 'Organization'}
                  <Button size="sm" variant="secondary" busy={busy === b.org_id} disabled={!!busy} onClick={async () => { if (await run(b.org_id, 'Offers are allowed again.', () => setOrgBlock(b.org_id, false))) void qc.invalidateQueries({ queryKey: ['my-org-blocks', uid] }) }}>Allow offers</Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {reports.data.length > 0 && (
          <Card>
            <h2 className="mb-3 font-semibold">Your reports about people</h2>
            <ul className="flex flex-col gap-2 text-sm">
              {reports.data.map((r) => <li key={r.id} className="flex items-center justify-between gap-2"><span>{REPORT_CATEGORIES[r.category]} · {formatDateTime(r.created_at)}</span><StatusBadge status={r.status} /></li>)}
            </ul>
          </Card>
        )}
      </div>
    </div>
  )
}

/** On a public organization page, for signed-in people: stop or allow new offers. */
export function OrgOfferBlock({ orgId }: { orgId: string }) {
  const { session } = useAuth()
  const uid = session?.user.id
  const qc = useQueryClient()
  const dialog = useDialog()
  const q = useQuery({ queryKey: ['my-org-blocks', uid], queryFn: () => getMyOrgBlocks(uid!), enabled: !!uid })
  const { busy, notice, run } = useAction()
  if (!uid || !q.data) return null
  const on = q.data.some((b) => b.org_id === orgId)
  return (
    <div className="mt-3 flex flex-col gap-2">
      <NoticeLine notice={notice} />
      <div><Button size="sm" variant="secondary" busy={!!busy} onClick={async () => {
        if (!on && !(await dialog.confirm({ title: 'Stop offers from this organization?', message: 'It cannot send you new offers. It is not told. Your applications, places and records stay.', confirmLabel: 'Stop offers' }))) return
        if (await run('block', on ? 'Offers are allowed again.' : 'New offers are stopped.', () => setOrgBlock(orgId, !on))) void qc.invalidateQueries({ queryKey: ['my-org-blocks', uid] })
      }}>{on ? 'Allow offers' : 'Stop offers from this organization'}</Button></div>
    </div>
  )
}

/** For organization staff, about one applicant: report privately; organization admins can stop new applications. */
export function ApplicantSafety({ orgId, volunteerId, name }: { orgId: string; volunteerId: string; name: string }) {
  const { roleIn } = useAuth()
  const admin = roleIn(orgId) === 'org_admin'
  const qc = useQueryClient()
  const dialog = useDialog()
  const blocks = useQuery({ queryKey: ['volunteer-blocks', orgId], queryFn: () => getVolunteerBlocks(orgId), enabled: admin })
  const { busy, notice, setNotice, run } = useAction()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string>()
  const block = blocks.data?.find((b) => b.volunteer_id === volunteerId)

  async function onReport(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget), text = String(f.get('description') ?? '')
    const problem = lengthProblem(text, 20, 2000)
    setError(problem ?? undefined)
    if (!problem && await run('report', 'Report sent privately to Worldkin administrators.', () => submitPersonReport(volunteerId, orgId, String(f.get('category')) as ReportCategory, text.trim()))) setOpen(false)
  }
  async function onBlock() {
    let reason: string | null = null
    if (!block) {
      reason = await dialog.prompt({ title: `Stop new applications from ${name}?`, message: 'Existing applications, offers and places stay. The volunteer is not told. Worldkin administrators can see the reason.', label: 'Reason (10–500 characters, private)', confirmLabel: 'Stop applications', danger: true })
      if (reason === null) return
      const problem = lengthProblem(reason, 10, 500)
      if (problem) { setNotice({ tone: 'error', text: problem }); return }
    }
    if (await run('block', block ? 'New applications are allowed again.' : 'New applications are stopped.', () => setVolunteerBlock(orgId, volunteerId, !block, reason?.trim() ?? null))) void qc.invalidateQueries({ queryKey: ['volunteer-blocks', orgId] })
  }

  return (
    <div className="flex flex-col gap-3 border-t border-neutral-100 pt-3">
      <NoticeLine notice={notice} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>Report privately</Button>
        {admin && blocks.data && <Button size="sm" variant="ghost" busy={busy === 'block'} disabled={!!busy} onClick={() => void onBlock()}>{block ? 'Allow new applications' : 'Stop new applications'}</Button>}
        {admin && blocks.isError && <p role="alert" className="text-sm text-rose-700">{toAppError(blocks.error).message}</p>}
      </div>
      {block && <p className="break-words text-xs text-ink-500">New applications are stopped: {block.reason}</p>}
      {open && (
        <form className="flex flex-col gap-3" onSubmit={(e) => void onReport(e)} noValidate>
          <Select label="What is it about?" name="category" options={Object.entries(REPORT_CATEGORIES).map(([value, label]) => ({ value, label }))} />
          <TextArea label="What happened?" name="description" maxLength={2000} error={error} hint="Only Worldkin administrators read this. The person is not told." />
          <div><Button type="submit" size="sm" busy={busy === 'report'} disabled={!!busy}>Send report</Button></div>
        </form>
      )}
    </div>
  )
}
