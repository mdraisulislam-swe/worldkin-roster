import { useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { getOrganizationsForReview } from '../lib/api'
import { toAppError } from '../lib/errors'
import { formatDateTime, formatShiftWindow } from '../lib/format'
import { TABLE } from '../lib/table'
import { useDialog } from '../components/dialog'
import { Alert, Button, Card, EmptyState, ErrorState, LoadingState, PageHeader, Select, StatusBadge, Tabs, TextArea, TextField } from '../components/ui'
import { WORK_MARKS_LIVE, correctionLimit, getWorkTimes, type WorkTimes } from '../lib/workMarks'
import {
  ATTENDANCE_V2_LIVE, PAGE, TEXT_MAX, actionErrors, actionSummary, allowedKinds, correctAttendance, getAttendanceHistory, getAttendanceQueue,
  getRecordedAttendance, parseHours, resolveAttendance, ruleText, toAttendanceError,
  type ActionErrors, type ActionKind, type AttendanceHistory, type QueueRow, type RecordedRow,
} from '../lib/attendance'

/** Attendance review (route /admin/attendance, behind RequirePlatformAdmin; the database checks again). */
export function AdminAttendancePage() {
  if (!ATTENDANCE_V2_LIVE) {
    return (
      <>
        <PageHeader title="Attendance review" />
        <EmptyState title="Not switched on yet">Attendance review needs a database update that has not been applied. Nothing is loaded or changed here.</EmptyState>
      </>
    )
  }
  return <AttendanceScreen />
}

type View = 'queue' | 'records'
export function AttendanceScreen() {
  const [params, setParams] = useSearchParams()
  const orgId = params.get('org') ?? ''
  const view: View = params.get('view') === 'records' ? 'records' : 'queue'
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1)
  const [open, setOpen] = useState<{ signupId: string; name: string; shift: string } | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const qc = useQueryClient()
  const orgs = useQuery({ queryKey: ['admin-orgs', ''], queryFn: () => getOrganizationsForReview() })
  const queue = useQuery({ queryKey: ['admin-attendance', 'queue', orgId, page], queryFn: () => getAttendanceQueue(orgId, page), enabled: !!orgId && view === 'queue', gcTime: 0 })
  const records = useQuery({ queryKey: ['admin-attendance', 'records', orgId, page], queryFn: () => getRecordedAttendance(orgId, page), enabled: !!orgId && view === 'records', gcTime: 0 })
  const org = orgs.data?.find((o) => o.id === orgId)
  const set = (next: Record<string, string>) => { setOpen(null); setNotice(null); setParams({ ...(orgId ? { org: orgId } : {}), view, ...next }) }
  const q = view === 'queue' ? queue : records
  const total = Number(q.data?.[0]?.total_count ?? 0)
  return (
    <div className="flex min-w-0 flex-col gap-6 [&>*:first-child]:mb-0">
      <PageHeader title="Attendance review" subtitle="Confirm attendance nobody recorded, or correct a mistake. Original records are never edited or deleted; every action is audited." />
      <p className="text-sm text-ink-700">If your account uses an authenticator, enter a code first under <Link className="text-brand-700 underline" to="/admin/security">Security</Link>.</p>
      {orgs.isPending && <LoadingState label="Loading organizations" />}
      {orgs.isError && <ErrorState message={toAppError(orgs.error).message} onRetry={() => orgs.refetch()} />}
      {orgs.data && (
        <Card>
          <Select label="Organization" value={orgId} onChange={(e) => set({ org: e.currentTarget.value, page: '1' })}
            options={[{ value: '', label: 'Choose an organization' }, ...orgs.data.filter((o) => o.status === 'verified' || o.status === 'suspended').map((o) => ({ value: o.id, label: `${o.name}${o.status === 'suspended' ? ' (suspended)' : ''}` }))]} />
        </Card>
      )}
      {org?.status === 'suspended' && <Alert tone="warning">This organization is suspended. Only shifts that ended before the suspension can be reviewed now.</Alert>}
      <div aria-live="polite" className="empty:-mt-6">{notice && <Alert tone="success">{notice}</Alert>}</div>
      {orgId && (
        <>
          <Tabs label="Attendance" controls="att-list" value={view} onChange={(v) => set({ view: v, page: '1' })} tabs={[{ value: 'queue', label: 'To review' }, { value: 'records', label: 'Recorded' }]} />
          {open && <DetailPanel key={open.signupId} {...open} onClose={() => setOpen(null)}
            onSaved={(text) => { setNotice(text); setOpen(null); void qc.invalidateQueries({ queryKey: ['admin-attendance'] }) }} />}
          <div id="att-list" role="tabpanel" aria-labelledby={`tab-att-list-${view}`}>
            {q.isPending && <LoadingState />}
            {q.isError && <ErrorState message={toAttendanceError(q.error).message} onRetry={() => q.refetch()} />}
            {q.data?.length === 0 && <EmptyState title={view === 'queue' ? 'Nothing to review' : 'No recorded attendance'} />}
            {view === 'queue' && queue.data && queue.data.length > 0 && <QueueTable rows={queue.data} onOpen={setOpen} />}
            {view === 'records' && records.data && records.data.length > 0 && <RecordsTable rows={records.data} onOpen={setOpen} />}
          </div>
          {total > PAGE && (
            <nav aria-label="Pagination" className="flex items-center gap-3">
              <Button variant="secondary" disabled={page <= 1} onClick={() => set({ page: String(page - 1) })}>Previous</Button>
              <span className="text-sm text-ink-500">Page {page} of {Math.ceil(total / PAGE)}</span>
              <Button variant="secondary" disabled={page * PAGE >= total} onClick={() => set({ page: String(page + 1) })}>Next</Button>
            </nav>
          )}
        </>
      )}
    </div>
  )
}

type OnOpen = (v: { signupId: string; name: string; shift: string }) => void
const shiftLabel = (r: { shift_title: string | null; starts_at: string; ends_at: string }) => `${r.shift_title ?? 'Shift'} · ${formatShiftWindow(r.starts_at, r.ends_at)}`
const Cell = ({ name, r }: { name: string; r: { shift_title: string | null; starts_at: string; ends_at: string; during_suspension: boolean; rule: string } }) => (
  <>
    <strong className="block text-sm">{name}</strong>
    <span className="block text-xs text-ink-500">{shiftLabel(r)}</span>
    {r.during_suspension && <span className="block text-xs font-medium text-amber-900">During a suspension</span>}
    {ruleText(r.rule) && <span className="block text-xs text-ink-700">{ruleText(r.rule)}</span>}
  </>
)

export function QueueTable({ rows, onOpen }: { rows: QueueRow[]; onOpen: OnOpen }) {
  return (
    <div className={TABLE.wrap}>
      <table className={TABLE.table}>
        <caption className="sr-only">Attendance to review</caption>
        <thead className={TABLE.thead}><tr><th scope="col" className={TABLE.th}>Volunteer and shift</th><th scope="col" className={TABLE.th}>Status</th><th scope="col" className={TABLE.th}><span className="sr-only">Actions</span></th></tr></thead>
        <tbody className={TABLE.tbody}>
          {rows.map((r) => (
            <tr key={r.signup_id} className={TABLE.tr}>
              <td className={TABLE.td}><Cell name={r.volunteer_name} r={r} /></td>
              <td className={TABLE.td}>{r.status === 'confirmed' ? <span className="text-sm text-ink-700">Not recorded</span> : <StatusBadge status={r.status} />}</td>
              <td className={`${TABLE.td} ${TABLE.fullSm} md:text-right`}><Button size="sm" variant="secondary" className="min-h-11" onClick={() => onOpen({ signupId: r.signup_id, name: r.volunteer_name, shift: shiftLabel(r) })}>Open</Button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function RecordsTable({ rows, onOpen }: { rows: RecordedRow[]; onOpen: OnOpen }) {
  return (
    <div className={TABLE.wrap}>
      <table className={TABLE.table}>
        <caption className="sr-only">Recorded attendance</caption>
        <thead className={TABLE.thead}><tr><th scope="col" className={TABLE.th}>Volunteer and shift</th><th scope="col" className={TABLE.th}>Original hours</th><th scope="col" className={TABLE.th}>Corrected hours</th><th scope="col" className={TABLE.th}><span className="sr-only">Actions</span></th></tr></thead>
        <tbody className={TABLE.tbody}>
          {rows.map((r) => {
            const original = Number(r.original_hours), current = Number(r.current_hours)
            return (
              <tr key={r.participation_id} className={TABLE.tr}>
                <td className={`${TABLE.td} ${TABLE.fullSm}`}><Cell name={r.volunteer_name} r={r} /></td>
                <td className={`${TABLE.td} tabular-nums`}><span className="md:hidden">Original: </span>{original} h</td>
                <td className={`${TABLE.td} tabular-nums`}><span className="md:hidden">Corrected: </span><strong>{current} h</strong>{current === 0 ? <span className="block text-xs font-medium text-rose-800">Reversed</span> : current !== original ? <span className="block text-xs font-medium text-amber-900">Corrected</span> : null}</td>
                <td className={`${TABLE.td} ${TABLE.fullSm} md:text-right`}><Button size="sm" variant="secondary" className="min-h-11" onClick={() => onOpen({ signupId: r.signup_id, name: r.volunteer_name, shift: shiftLabel(r) })}>Open</Button></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function DetailPanel({ signupId, name, shift, onClose, onSaved }: { signupId: string; name: string; shift: string; onClose: () => void; onSaved: (text: string) => void }) {
  // Holds private evidence: not kept in the cache after closing.
  const q = useQuery({ queryKey: ['admin-attendance', 'history', signupId], queryFn: () => getAttendanceHistory(signupId), gcTime: 0, staleTime: 0 })
  const times = useQuery({ queryKey: ['admin-attendance', 'work-times', signupId], queryFn: () => getWorkTimes([signupId]), enabled: WORK_MARKS_LIVE, gcTime: 0, staleTime: 0 })
  const dialog = useDialog()
  const busy = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<{ text: string; reload: boolean } | null>(null)

  async function save(kind: ActionKind, hours: number | null, reason: string, evidence: string) {
    const h = q.data
    if (busy.current || !h) return
    busy.current = true
    try {
      const current = h.record ? Number(h.record.current_hours) : null
      const reversal = kind === 'correct' && hours === 0
      const message = <><p>{actionSummary(kind, hours, current)}</p><p className="mt-2">The original record is kept. {kind === 'correct' ? 'The volunteer is notified and sees the reason.' : h.signup.status === 'no_show' ? 'The volunteer sees the reason.' : 'This is written to the audit log.'}</p></>
      const go = reversal
        ? (await dialog.prompt({ title: `Reverse attendance for ${name}?`, message, label: 'Type REVERSE to confirm', confirmLabel: 'Reverse attendance', danger: true, validate: (v) => (v === 'REVERSE' ? null : 'Type REVERSE in capital letters.') })) === 'REVERSE'
        : await dialog.confirm({ title: `Save for ${name}?`, message, confirmLabel: 'Save' })
      if (!go) return
      setSaving(true); setError(null)
      if (kind === 'correct') await correctAttendance({ participationId: h.record!.id, expected: current!, hours: hours!, reason, evidence })
      else await resolveAttendance({ signupId, attended: kind === 'confirm', hours, reason, evidence })
      onSaved(kind === 'no_show' ? `${name}: no-show recorded.` : kind === 'confirm' ? `${name}: ${hours} h confirmed.` : reversal ? `${name}: attendance reversed. The original record is kept.` : `${name}: corrected to ${hours} h. The original record is kept.`)
    } catch (err) {
      const e = toAttendanceError(err)
      setError({ text: e.message, reload: ['WK_CORRECTION_CONFLICT', 'WK_ALREADY_RECORDED', 'ATTENDANCE_UNCONFIRMED'].includes(e.code ?? '') })
    } finally { busy.current = false; setSaving(false) }
  }

  return (
    <Card className="sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h2 className="text-xl font-semibold">{name}</h2><p className="text-sm text-ink-500">{shift}</p></div>
        <Button variant="ghost" disabled={saving} onClick={onClose}>Close</Button>
      </div>
      {q.isPending && <LoadingState label="Loading history" />}
      {q.isError && <ErrorState message={toAttendanceError(q.error).message} onRetry={() => q.refetch()} />}
      {error && <div className="mt-4"><Alert tone="error">{error.text}{error.reload && <> <button type="button" className="underline" onClick={() => { setError(null); void q.refetch() }}>Reload</button></>}</Alert></div>}
      {times.isError && <ErrorState message={toAttendanceError(times.error).message} onRetry={() => times.refetch()} />}
      {WORK_MARKS_LIVE && times.isPending && <LoadingState label="Loading work times" />}
      {q.data && !q.isFetching && (!WORK_MARKS_LIVE || times.isSuccess) && <DetailView h={q.data} times={WORK_MARKS_LIVE ? times.data?.[signupId] ?? {} : undefined} saving={saving} onSave={(...a) => void save(...a)} />}
      {q.data && q.isFetching && <LoadingState label="Reloading" />}
    </Card>
  )
}

/** `times` is undefined while work times are switched off: the shift length is the limit, as before. */
export function DetailView({ h, times, saving, onSave }: { h: AttendanceHistory; times?: WorkTimes; saving: boolean; onSave: (kind: ActionKind, hours: number | null, reason: string, evidence: string) => void }) {
  const current = h.record ? Number(h.record.current_hours) : null
  const blocked = ruleText(h.rule)
  const limit = times ? correctionLimit(times, Number(h.shift_hours), h.record ? Number(h.record.original_hours) : null) : null
  return (
    <div className="mt-4 flex flex-col gap-5">
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div><dt className="text-ink-500">Status</dt><dd className="font-medium">{h.signup.status === 'confirmed' ? 'Not recorded' : h.signup.status === 'no_show' ? 'No-show' : current === 0 ? 'Attended (reversed)' : 'Attended'}</dd></div>
        <div><dt className="text-ink-500">Shift length</dt><dd className="font-medium">{Number(h.shift_hours)} h</dd></div>
        {limit && <div><dt className="text-ink-500">Recorded work time</dt><dd className="font-medium">{limit.from === 'recorded' ? `${limit.max} h` : 'Not recorded'}</dd></div>}
        {limit && times?.started && <div><dt className="text-ink-500">Work started</dt><dd className="font-medium">{formatDateTime(times.started)}</dd></div>}
        {limit && times?.completed && <div><dt className="text-ink-500">Work completed</dt><dd className="font-medium">{formatDateTime(times.completed)}</dd></div>}
        <div><dt className="text-ink-500">Original hours</dt><dd className="font-medium">{h.record ? `${Number(h.record.original_hours)} h` : '—'}</dd></div>
        <div><dt className="text-ink-500">Corrected hours</dt><dd className="font-medium">{current !== null ? `${current} h` : '—'}</dd></div>
      </dl>
      <section aria-label="Correction history">
        <h3 className="font-semibold">Correction history</h3>
        {h.corrections.length === 0 ? <p className="mt-1 text-sm text-ink-500">No corrections.</p> : (
          <ol className="mt-2 flex flex-col gap-2">
            {h.corrections.map((c) => (
              <li key={c.id} className="rounded-lg border border-neutral-100 p-3 text-sm [overflow-wrap:anywhere]">
                <p className="font-medium">{c.kind === 'no_show_reversed' ? `No-show reversed: ${Number(c.hours_after)} h` : `${Number(c.hours_before)} → ${Number(c.hours_after)} h`} <span className="font-normal text-ink-500">· {formatDateTime(c.created_at)}</span></p>
                <p><span className="text-ink-500">Reason:</span> {c.reason}</p>
                <p><span className="text-ink-500">Evidence (administrators only):</span> {c.evidence}</p>
              </li>
            ))}
          </ol>
        )}
      </section>
      {blocked ? <Alert tone="info">{blocked}</Alert> : <ActionForm h={h} limit={limit} current={current} saving={saving} onSave={onSave} />}
    </div>
  )
}

const KIND_LABELS: Record<ActionKind, string> = { confirm: 'Confirm hours', no_show: 'Did not attend', correct: 'Correct hours' }

function ActionForm({ h, limit, current, saving, onSave }: { h: AttendanceHistory; limit: ReturnType<typeof correctionLimit> | null; current: number | null; saving: boolean; onSave: (kind: ActionKind, hours: number | null, reason: string, evidence: string) => void }) {
  // Without a recorded time there is nothing to confirm; absence is still possible.
  const kinds = allowedKinds(h.signup.status).filter((k) => k !== 'confirm' || !limit || limit.max > 0)
  const [kind, setKind] = useState<ActionKind | null>(kinds.length === 1 ? kinds[0] : null)
  const [errors, setErrors] = useState<ActionErrors>({})
  const max = limit ? limit.max : Number(h.shift_hours)
  if (limit && kinds.length === 0) return <Alert tone="info">{limit.from === 'recorded' ? 'The recorded work time is too short to confirm hours.' : 'Hours cannot be confirmed: the start and the completion of the work were not both recorded.'}</Alert>
  if (kinds.length === 0 || (kinds[0] === 'correct' && !h.record)) return <Alert tone="info">Nothing can be recorded for this sign-up.</Alert>
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (saving || !kind) return
    const f = new FormData(e.currentTarget)
    const v = { kind, hours: String(f.get('hours') ?? ''), reason: String(f.get('reason') ?? ''), evidence: String(f.get('evidence') ?? '') }
    const errs = actionErrors(v, max, current)
    setErrors(errs)
    if (Object.keys(errs).length) return
    onSave(kind, kind === 'no_show' ? null : parseHours(v.hours), v.reason.trim(), v.evidence.trim())
  }
  return (
    <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate autoComplete="off">
      {kinds.length > 1 && (
        <fieldset className="flex flex-col gap-1 text-sm">
          <legend className="font-semibold">What happened?</legend>
          {kinds.map((k) => <label key={k} className="flex min-h-11 items-center gap-2"><input type="radio" name="kind" checked={kind === k} disabled={saving} onChange={() => { setKind(k); setErrors({}) }} />{KIND_LABELS[k]}</label>)}
        </fieldset>
      )}
      {kinds.length === 1 && <h3 className="font-semibold">{h.signup.status === 'no_show' ? 'Reverse this no-show' : KIND_LABELS[kinds[0]]}</h3>}
      {limit && (kind !== 'no_show' || limit.max === 0) && <p className="text-sm text-ink-700">{limit.from === 'recorded' ? `The limit is the recorded work time: ${limit.max} h.` : limit.from === 'verified' ? `No complete work time was recorded, so the limit is what was first verified: ${limit.max} h.` : 'Hours cannot be confirmed: the start and the completion of the work were not both recorded.'}</p>}
      {kind && (
        <>
          {kind !== 'no_show' && <TextField label={kind === 'correct' ? `New hours (0 reverses the attendance, up to ${max})` : `Hours attended (up to ${max})`} name="hours" inputMode="decimal" disabled={saving} error={errors.hours} />}
          <TextArea label={kind === 'correct' || h.signup.status === 'no_show' ? 'Reason (the volunteer will see this)' : 'Reason'} name="reason" maxLength={TEXT_MAX} disabled={saving} error={errors.reason} />
          <TextArea label="Supporting evidence (administrators only)" name="evidence" maxLength={TEXT_MAX} disabled={saving} error={errors.evidence} hint="Say what you checked and where it is kept. Do not enter medical or other sensitive details." />
          <div><Button type="submit" busy={saving}>Review and save</Button></div>
        </>
      )}
    </form>
  )
}
