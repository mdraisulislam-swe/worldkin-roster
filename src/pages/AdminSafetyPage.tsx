import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toAppError } from '../lib/errors'
import { formatDateTime } from '../lib/format'
import type { ComplaintStatus } from '../lib/platform'
import { APPEAL_KINDS, REPORT_CATEGORIES, SAFETY_V2_LIVE, decideAppeal, getAdminReports, getAllAppeals, handleReport, lengthProblem } from '../lib/safety'
import { Alert, Button, Card, EmptyState, ErrorState, LoadingState, PageHeader, StatusBadge } from '../components/ui'
import { useDialog } from '../components/dialog'

const NEXT: Record<ComplaintStatus, ComplaintStatus[]> = { open: ['in_review', 'resolved', 'dismissed'], in_review: ['resolved', 'dismissed'], resolved: [], dismissed: [] }
const LABEL: Record<ComplaintStatus, string> = { open: 'Open', in_review: 'Start review', resolved: 'Resolve', dismissed: 'Dismiss' }

/** Platform administrators: reports about people, and appeals. Accepting an appeal undoes the decision in the same step. */
export function AdminSafetyPage() {
  return (
    <div className="flex min-w-0 flex-col gap-6 [&>*:first-child]:mb-0">
      <PageHeader title="Safety and appeals" subtitle="Private. The people and organizations concerned never see reports or notes." />
      {SAFETY_V2_LIVE ? <Queues /> : <Alert tone="info">Not switched on yet. It needs a database update that has not been applied.</Alert>}
    </div>
  )
}

function Queues() {
  const qc = useQueryClient()
  const dialog = useDialog()
  const reports = useQuery({ queryKey: ['admin-person-reports'], queryFn: getAdminReports })
  const appeals = useQuery({ queryKey: ['admin-appeals'], queryFn: getAllAppeals })
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)

  async function run(id: string, done: string, key: string, work: () => Promise<unknown>) {
    if (busy) return
    setBusy(id); setNotice(null)
    try { await work(); setNotice({ tone: 'success', text: done }) }
    catch (err) { setNotice({ tone: 'error', text: toAppError(err).message }) }
    finally { setBusy(null); void qc.invalidateQueries({ queryKey: [key] }) }
  }
  async function ask(title: string, label: string, danger: boolean): Promise<string | null> {
    const v = await dialog.prompt({ title, label, confirmLabel: 'Save', danger })
    if (v === null) return null
    const problem = lengthProblem(v, 10, 1000)
    if (problem) { setNotice({ tone: 'error', text: problem }); return null }
    return v.trim()
  }

  return (
    <>
      <div aria-live="polite" className="empty:-mt-6">{notice && <Alert tone={notice.tone}>{notice.text}</Alert>}</div>
      <section aria-labelledby="ap-h">
        <h2 id="ap-h" className="mb-3 text-lg font-semibold">Appeals</h2>
        {appeals.isPending ? <LoadingState /> : appeals.isError ? <ErrorState message={toAppError(appeals.error).message} onRetry={() => void appeals.refetch()} /> : appeals.data.length === 0 ? <EmptyState title="No appeals" /> : (
          <ul className="flex flex-col gap-3">
            {appeals.data.map((a) => (
              <li key={a.id}><Card className="sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="text-base font-semibold">{APPEAL_KINDS[a.kind].replace('My', 'A').replace('my', 'the')}</h3><StatusBadge status={a.status} /></div>
                <p className="text-xs text-ink-500">Sent {formatDateTime(a.created_at)} · decision of {formatDateTime(a.decided_on)} · id {a.target_id.slice(0, 8)}</p>
                <p className="mt-2 whitespace-pre-line break-words text-sm text-ink-700">{a.statement}</p>
                {a.answer && <p className="mt-2 break-words rounded-md bg-brand-50 p-2 text-sm"><span className="font-medium">Answer:</span> {a.answer}</p>}
                {a.status === 'open' && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {[true, false].map((yes) => (
                      <Button key={String(yes)} size="sm" variant={yes ? 'primary' : 'secondary'} busy={busy === a.id} disabled={!!busy} onClick={async () => {
                        const answer = await ask(yes ? 'Accept this appeal? The decision is undone now.' : 'Decline this appeal?', 'Answer to the person (10–1000 characters)', !yes)
                        if (answer) await run(a.id, yes ? 'Accepted; the decision was undone.' : 'Declined.', 'admin-appeals', () => decideAppeal(a.id, yes, answer))
                      }}>{yes ? 'Accept' : 'Decline'}</Button>
                    ))}
                  </div>
                )}
              </Card></li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="rep-h">
        <h2 id="rep-h" className="mb-3 text-lg font-semibold">Reports about people</h2>
        {reports.isPending ? <LoadingState /> : reports.isError ? <ErrorState message={toAppError(reports.error).message} onRetry={() => void reports.refetch()} /> : reports.data.length === 0 ? <EmptyState title="No reports" /> : (
          <ul className="flex flex-col gap-3">
            {reports.data.map((r) => (
              <li key={r.report_id}><Card className="sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="text-base font-semibold">{r.subject_name} · {REPORT_CATEGORIES[r.category]}</h3><StatusBadge status={r.status} /></div>
                <p className="text-xs text-ink-500">by {r.reporter_name} · {r.org_name} · {formatDateTime(r.created_at)}</p>
                <p className="mt-2 whitespace-pre-line break-words text-sm text-ink-700">{r.description}</p>
                {r.admin_note && <p className="mt-2 break-words text-sm text-ink-500">Note: {r.admin_note}</p>}
                {NEXT[r.status].length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {NEXT[r.status].map((s) => (
                      <Button key={s} size="sm" variant={s === 'resolved' ? 'primary' : 'secondary'} busy={busy === r.report_id} disabled={!!busy} onClick={async () => {
                        const note = s === 'in_review' ? null : await ask(`${LABEL[s]} this report?`, 'Private note (10–1000 characters)', s === 'dismissed')
                        if (s === 'in_review' || note) await run(r.report_id, 'Report updated; the reporter was told the status only.', 'admin-person-reports', () => handleReport(r.report_id, s, note))
                      }}>{LABEL[s]}</Button>
                    ))}
                  </div>
                )}
              </Card></li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
