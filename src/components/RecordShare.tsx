import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../auth/AuthProvider'
import { toAppError } from '../lib/errors'
import { CHECK_LIMITS, checkLabel, createShare, getMyShares, getPublicChecks, revokeShare, shareUrl } from '../lib/records'
import { Alert, Button, Card, Select } from './ui'
import { useDialog } from './dialog'

/** Create, copy once and end a secret link to one certificate, or to the whole passport. */
export function RecordShare({ participationId }: { participationId: string | null }) {
  const { session } = useAuth()
  const uid = session!.user.id
  const qc = useQueryClient()
  const dialog = useDialog()
  const q = useQuery({ queryKey: ['record-shares', uid], queryFn: () => getMyShares(uid) })
  const [days, setDays] = useState('30')
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const active = q.data?.find((s) => s.participation_id === participationId)

  async function run(done: string, work: () => Promise<string | null>) {
    if (busy) return
    setBusy(true); setNotice(null)
    try { setUrl(await work()); setNotice({ tone: 'success', text: done }) }
    catch (err) { setNotice({ tone: 'error', text: toAppError(err).message }) }
    finally { setBusy(false); void qc.invalidateQueries({ queryKey: ['record-shares', uid] }) }
  }
  async function onCreate() {
    if (!(await dialog.confirm({ title: participationId ? 'Share this certificate?' : 'Share your passport?', message: `Anyone with the link sees your name, verified hours, dates, opportunities and organizations, and nothing else.${active ? ' Your current link stops working.' : ''}`, confirmLabel: 'Create link' }))) return
    await run('Link created. Copy it now: it is not shown again.', async () => shareUrl(window.location.origin, (await createShare(participationId, days ? Number(days) : null)).token))
  }

  return (
    <Card className="print:hidden sm:p-7">
      <h2 className="text-xl font-semibold">{participationId ? 'Let someone check this certificate' : 'Share your passport'}</h2>
      <p className="mt-1 text-sm text-ink-500">Private until you create a link. No contact details, location or reviews are shown. You can end the link at any time.</p>
      <div aria-live="polite" className="mt-3 empty:hidden">{notice && <Alert tone={notice.tone}>{notice.text}</Alert>}</div>
      {url && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 break-all rounded bg-neutral-100 p-2 text-xs">{url}</code>
          <Button size="sm" variant="secondary" onClick={() => { navigator.clipboard.writeText(url).then(() => setNotice({ tone: 'success', text: 'Copied.' }), () => setNotice({ tone: 'error', text: 'Copying failed. Select the link and copy it.' })) }}>Copy</Button>
        </div>
      )}
      {q.isError && <p role="alert" className="mt-2 text-sm text-rose-700">{toAppError(q.error).message}</p>}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <Select label="Works for" name="days" value={days} onChange={(e) => setDays(e.currentTarget.value)} options={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '365', label: '1 year' }, { value: '', label: 'Until I end it' }]} />
        <Button busy={busy} disabled={!q.data} onClick={() => void onCreate()}>{active ? 'Create a new link' : 'Create link'}</Button>
        {active && <Button variant="secondary" busy={busy} onClick={() => void run('The link no longer works.', async () => { await revokeShare(active.id); return null })}>End link</Button>}
      </div>
    </Card>
  )
}

/** Which checks are current for an organization, with what they do not mean. */
export function PublicChecks({ orgId }: { orgId: string }) {
  const q = useQuery({ queryKey: ['public-checks', orgId], queryFn: () => getPublicChecks(orgId) })
  if (q.isPending) return null
  if (q.isError) return <li role="alert" className="text-rose-700">The checks could not be loaded.</li>
  return <>{q.data.map((c) => <li key={c.kind}><strong>{checkLabel(c.kind)}</strong> on {c.checked_on}. <span className="text-ink-500">{CHECK_LIMITS[c.kind]}</span></li>)}</>
}
