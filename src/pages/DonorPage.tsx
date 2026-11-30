import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { toAppError } from '../lib/errors'
import { useNow } from '../lib/useNow'
import { DONOR_DISTRICTS, DONOR_GROUPS, DONOR_V2_LIVE, closeDonorRequest, contactProblem, createDonorRequest, dhakaDate, districtName, getDonorContacts, getDonorCount, getDonorInbox, getOpenRequest, requestProblem, respondDonorRequest, type DonorRequest } from '../lib/donor'
import { Alert, Button, Card, ErrorState, LoadingState, PageHeader, Select, TextArea, TextField } from '../components/ui'
import { useDialog } from '../components/dialog'

/** Voluntary blood donor requests: a count per district, an anonymous request, and a contact only from who accepts. */
export function DonorPage() {
  return (
    <div className="flex flex-col gap-6 [&>*:first-child]:mb-0">
      <PageHeader title="Blood donor requests" subtitle="Voluntary. Worldkin does not check medical eligibility and is not an emergency service." />
      <Alert tone="warning">In an emergency, contact a hospital or your national emergency number. The same blood group does not mean a donation is medically suitable; a medical professional decides.</Alert>
      {DONOR_V2_LIVE ? <DonorBody /> : <Alert tone="info">Not available yet.</Alert>}
    </div>
  )
}

function DonorBody() {
  const { session } = useAuth()
  const uid = session!.user.id
  const qc = useQueryClient()
  const dialog = useDialog()
  const inbox = useQuery({ queryKey: ['donor-inbox', uid], queryFn: getDonorInbox })
  const open = useQuery({ queryKey: ['donor-request', uid], queryFn: () => getOpenRequest(uid) })
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)

  async function run(what: string, done: string, work: () => Promise<unknown>) {
    if (busy) return
    setBusy(what); setNotice(null)
    try { await work(); setNotice({ tone: 'success', text: done }) } catch (err) { setNotice({ tone: 'error', text: toAppError(err).message }) }
    finally { setBusy(null); for (const k of ['donor-inbox', 'donor-request', 'donor-contacts', 'donor-count']) void qc.invalidateQueries({ queryKey: [k] }) }
  }
  async function accept(id: string) {
    const contact = await dialog.prompt({ title: 'Accept this request?', message: 'What you write is shown only to this requester, until you withdraw, the request is closed or its date passes. They may copy it. Meet only at a hospital or blood bank.', label: 'Contact to share (phone or email)', confirmLabel: 'Accept and share' })
    if (contact === null) return
    const problem = contactProblem(contact)
    if (problem) { setNotice({ tone: 'error', text: problem }); return }
    await run(id, 'Accepted. Your contact was shared with the requester.', () => respondDonorRequest(id, true, contact.trim()))
  }

  if (inbox.isPending || open.isPending) return <LoadingState />
  if (inbox.isError || open.isError) return <ErrorState message={toAppError(inbox.error ?? open.error).message} onRetry={() => { void inbox.refetch(); void open.refetch() }} />
  return (
    <>
      <div aria-live="polite" className="empty:-mt-6">{notice && <Alert tone={notice.tone}>{notice.text}</Alert>}</div>
      <section aria-labelledby="in-h">
        <h2 id="in-h" className="mb-3 text-lg font-semibold">Requests to you</h2>
        {inbox.data.length === 0 ? <p className="text-sm text-ink-500">None. You receive requests only while you are available as a donor (Profile).</p> : (
          <ul className="flex flex-col gap-3">
            {inbox.data.map((r) => (
              <li key={r.request_id}><Card>
                <h3 className="font-semibold">{r.first_name} asks for {r.blood_group} in {districtName(r.district)}</h3>
                <p className="text-xs text-ink-500">Until {r.needed_by}</p>
                <p className="mt-2 whitespace-pre-line break-words text-sm text-ink-700">{r.note}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {r.status === 'pending' && <Button size="sm" busy={busy === r.request_id} disabled={!!busy} onClick={() => void accept(r.request_id)}>Accept</Button>}
                  <Button size="sm" variant="secondary" busy={busy === r.request_id} disabled={!!busy} onClick={() => void run(r.request_id, r.status === 'accepted' ? 'Withdrawn. Your contact was deleted here.' : 'Declined.', () => respondDonorRequest(r.request_id, false, null))}>{r.status === 'accepted' ? 'Withdraw' : 'Decline'}</Button>
                  <Link className="text-sm text-brand-700 underline" to="/me/complaints">Report privately</Link>
                </div>
              </Card></li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="rq-h">
        <h2 id="rq-h" className="mb-3 text-lg font-semibold">Your request</h2>
        {open.data
          ? <OpenRequest request={open.data} busy={!!busy} onClose={async () => { if (await dialog.confirm({ title: 'Close this request?', message: 'Shared contacts are deleted here.', confirmLabel: 'Close request' })) await run('close', 'Request closed.', () => closeDonorRequest(open.data!.id)) }} />
          : <NewRequest busy={busy === 'new'} onSend={(b, d, n, u) => run('new', 'Request sent. You will be notified if someone accepts.', () => createDonorRequest(b, d, n, u))} />}
      </section>
    </>
  )
}

function OpenRequest({ request, busy, onClose }: { request: DonorRequest; busy: boolean; onClose: () => void }) {
  const q = useQuery({ queryKey: ['donor-contacts', request.id], queryFn: () => getDonorContacts(request.id) })
  return (
    <Card>
      <h3 className="font-semibold">{request.blood_group} in {districtName(request.district)}, until {request.needed_by}</h3>
      <p className="mt-1 break-words text-sm text-ink-700">{request.note}</p>
      {q.isError ? <p role="alert" className="mt-2 text-sm text-rose-700">{toAppError(q.error).message}</p>
        : q.data && q.data.length > 0 ? <ul className="mt-3 flex flex-col gap-1 text-sm">{q.data.map((c, i) => <li key={i}><strong>{c.first_name}</strong>: {c.contact}</li>)}</ul>
        : q.data && <p className="mt-2 text-sm text-ink-500">Nobody has accepted yet. You are not told who or how many were asked.</p>}
      <div className="mt-3"><Button size="sm" variant="secondary" disabled={busy} onClick={onClose}>Close request</Button></div>
    </Card>
  )
}

function NewRequest({ busy, onSend }: { busy: boolean; onSend: (blood: string, district: string, note: string, neededBy: string) => Promise<void> }) {
  const now = useNow()
  const [blood, setBlood] = useState(''), [district, setDistrict] = useState('')
  const [error, setError] = useState<string>()
  const q = useQuery({ queryKey: ['donor-count', blood, district], queryFn: () => getDonorCount(blood, district), enabled: !!blood && !!district })
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget), note = String(f.get('note') ?? ''), until = String(f.get('needed_by') ?? '')
    const problem = requestProblem(note, until, now)
    setError(problem ?? undefined)
    if (!problem) void onSend(blood, district, note.trim(), until)
  }
  return (
    <Card>
      <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Blood group needed" name="blood" value={blood} onChange={(e) => setBlood(e.currentTarget.value)} options={[{ value: '', label: 'Choose' }, ...DONOR_GROUPS.map((g) => ({ value: g, label: g }))]} />
          <Select label="District (Bangladesh)" name="district" value={district} onChange={(e) => setDistrict(e.currentTarget.value)} options={[{ value: '', label: 'Choose' }, ...DONOR_DISTRICTS.map((d) => ({ value: d.code, label: d.name }))]} />
        </div>
        <p aria-live="polite" className="text-sm text-ink-700">{q.isFetching ? 'Checking…' : q.isError ? toAppError(q.error).message : q.data === undefined ? 'Choose a blood group and a district.' : q.data === 0 ? 'Fewer than 5 available donors, so nothing is shown and no request can be sent.' : `At least ${q.data} available donors.`}</p>
        {!!q.data && (
          <>
            <TextArea label="What donors should know" name="note" maxLength={300} error={error} hint="For example the hospital. Do not include a patient’s name, or phone numbers." />
            <TextField label="Needed until" name="needed_by" type="date" min={dhakaDate(now)} max={dhakaDate(now, 14)} />
            <div><Button type="submit" busy={busy}>Send request</Button></div>
          </>
        )}
      </form>
    </Card>
  )
}
