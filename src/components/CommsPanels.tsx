import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toAppError } from '../lib/errors'
import { MUTABLE_KINDS, announcementProblems, getMuted, getOrgReport, periodProblem, reportCsv, saveMuted, sendAnnouncement, type MutableKind } from '../lib/comms'
import { downloadCsv } from '../lib/records'
import { useNow } from '../lib/useNow'
import { Alert, Button, Card, Checkbox, ErrorState, LoadingState, TextArea, TextField } from './ui'

type Notice = { tone: 'success' | 'error'; text: string } | null
const NoticeLine = ({ notice }: { notice: Notice }) => <div aria-live="polite" className="empty:hidden">{notice && <Alert tone={notice.tone}>{notice.text}</Alert>}</div>

export function AnnouncementCard({ opportunityId }: { opportunityId: string }) {
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState(false)
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget, f = new FormData(form), title = String(f.get('title') ?? ''), body = String(f.get('body') ?? '')
    const errs = announcementProblems(title, body)
    setErrors(errs)
    if (busy || Object.keys(errs).length) return
    setBusy(true); setNotice(null)
    try { const r = await sendAnnouncement(opportunityId, title.trim(), body.trim()); setNotice({ tone: 'success', text: `Sent to ${r.recipients} confirmed volunteer${r.recipients === 1 ? '' : 's'}.` }); form.reset() }
    catch (err) { setNotice({ tone: 'error', text: toAppError(err).message }) } finally { setBusy(false) }
  }
  return (
    <Card>
      <h2 className="mb-2 text-base font-semibold">Announcement</h2>
      <form className="flex flex-col gap-3" onSubmit={(e) => void onSubmit(e)} noValidate>
        <NoticeLine notice={notice} />
        <TextField label="Title" name="title" maxLength={120} error={errors.title} />
        <TextArea label="Message" name="body" maxLength={500} error={errors.body} hint="In the app, to volunteers with a confirmed place on an upcoming shift. Two a day. No links." />
        <div><Button type="submit" size="sm" busy={busy}>Send</Button></div>
      </form>
    </Card>
  )
}

export function NotificationPreferences({ userId }: { userId: string }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['muted', userId], queryFn: () => getMuted(userId) })
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState(false)
  if (q.isPending) return <LoadingState label="Loading preferences" />
  if (q.isError) return <ErrorState message={toAppError(q.error).message} onRetry={() => void q.refetch()} />
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    if (busy) return
    setBusy(true); setNotice(null)
    try { await saveMuted(userId, (Object.keys(MUTABLE_KINDS) as MutableKind[]).filter((k) => f.get(k) !== 'on')); setNotice({ tone: 'success', text: 'Preferences saved.' }) }
    catch (err) { setNotice({ tone: 'error', text: toAppError(err).message }) } finally { setBusy(false); void qc.invalidateQueries({ queryKey: ['muted', userId] }) }
  }
  return (
    <Card className="mt-6">
      <h2 className="mb-2 font-semibold">What you are told in the app</h2>
      <form key={q.data.join()} className="flex flex-col gap-2" onSubmit={(e) => void onSubmit(e)}>
        <NoticeLine notice={notice} />
        {(Object.entries(MUTABLE_KINDS) as [MutableKind, string][]).map(([k, label]) => <Checkbox key={k} label={label} name={k} defaultChecked={!q.data.includes(k)} />)}
        <p className="text-xs text-ink-500">Offers, cancellations, account and safety notices always arrive.</p>
        <div><Button type="submit" size="sm" busy={busy}>Save preferences</Button></div>
      </form>
    </Card>
  )
}

export function OrgReport({ orgId }: { orgId: string }) {
  const now = useNow()
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  const [from, setFrom] = useState(() => day(now - 90 * 86_400_000)), [to, setTo] = useState(() => day(now))
  const problem = periodProblem(from, to)
  const q = useQuery({ queryKey: ['org-report', orgId, from, to], queryFn: () => getOrgReport(orgId, from, to), enabled: !problem })
  return (
    <section aria-labelledby="rep-h">
      <h2 id="rep-h" className="mb-3 text-xl font-semibold">Verified results</h2>
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <TextField label="From" type="date" value={from} onChange={(e) => setFrom(e.currentTarget.value)} />
          <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.currentTarget.value)} />
          <Button size="sm" variant="secondary" disabled={!q.data?.length} onClick={() => q.data && downloadCsv('worldkin-organization-report.csv', reportCsv(q.data, from, to))}>Export CSV</Button>
        </div>
        {problem ? <p role="alert" className="mt-2 text-sm text-rose-700">{problem}</p> : q.isPending ? <LoadingState label="Loading results" /> : q.isError ? <ErrorState message={toAppError(q.error).message} onRetry={() => void q.refetch()} /> : q.data.length === 0 ? <p className="mt-3 text-sm text-ink-500">No shifts were held in this period.</p> : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr>{['Opportunity', 'Shifts', 'Volunteers', 'Sessions', 'Hours', 'No-shows'].map((h) => <th key={h} scope="col" className="px-2 py-1 font-medium">{h}</th>)}</tr></thead>
              <tbody>{q.data.map((r) => <tr key={r.opportunity_id} className="border-t border-neutral-100"><td className="px-2 py-1">{r.title}</td><td className="px-2 py-1">{r.shifts_held}</td><td className="px-2 py-1">{r.volunteers}</td><td className="px-2 py-1">{r.sessions}</td><td className="px-2 py-1">{Number(r.verified_hours)}</td><td className="px-2 py-1">{r.no_shows}</td></tr>)}</tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-ink-500">Only attendance your team confirmed. Dates in UTC.</p>
      </Card>
    </section>
  )
}
