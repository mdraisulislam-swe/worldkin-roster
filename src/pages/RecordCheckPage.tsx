import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toAppError } from '../lib/errors'
import { CAUSE_LABELS, formatDateTime } from '../lib/format'
import { RECORDS_V2_LIVE, getSharedRecord, readShareToken, type SharedRecord } from '../lib/records'
import { Alert, Card, EmptyState, ErrorState, LoadingState, PageHeader } from '../components/ui'

/** Public: opens a certificate or passport that its owner shared. The secret stays in the fragment. */
export function RecordCheckPage() {
  const [token] = useState(() => readShareToken(window.location.hash))
  const q = useQuery({ queryKey: ['shared-record', token], queryFn: () => getSharedRecord(token!), enabled: RECORDS_V2_LIVE && !!token, retry: false })
  if (!RECORDS_V2_LIVE) return <EmptyState title="Not available yet" />
  if (token && q.isPending) return <LoadingState label="Checking the record" />
  if (q.isError) return <ErrorState title="The record could not be checked" message={toAppError(q.error).message} onRetry={() => void q.refetch()} />
  return <SharedRecordView record={q.data ?? null} />
}

export function SharedRecordView({ record }: { record: SharedRecord | null }) {
  if (!record) return <EmptyState title="Nothing to show">This link is wrong, has expired or was ended by its owner. It does not confirm a record.</EmptyState>
  return (
    <div className="flex flex-col gap-6 [&>*:first-child]:mb-0">
      <PageHeader title={record.kind === 'passport' ? 'Volunteer experience passport' : 'Volunteer certificate'} subtitle={<>{record.name} · {Number(record.hours)} verified hours</>} />
      <Alert tone="success">This record is in Worldkin Roster. Checked {formatDateTime(record.checked_at)}.</Alert>
      <ul className="flex flex-col gap-3">
        {record.entries.map((e, i) => (
          <li key={i}><Card>
            <h2 className="font-semibold">{e.opportunity}</h2>
            <p className="text-sm text-ink-700">{e.organization} · {CAUSE_LABELS[e.cause]} · {e.date}</p>
            <p className="text-sm"><strong>{Number(e.hours)}</strong> verified hours</p>
            {e.skills.length > 0 && <p className="text-xs text-ink-500">Skills the listing asked for: {e.skills.join(', ')}</p>}
          </Card></li>
        ))}
      </ul>
      <p className="text-xs text-ink-500">Attendance was confirmed by the organization or a Worldkin administrator, never by the volunteer. Worldkin has not checked the person’s identity.</p>
    </div>
  )
}
