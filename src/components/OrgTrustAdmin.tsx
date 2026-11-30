import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toAppError } from '../lib/errors'
import { formatDateTime } from '../lib/format'
import { useNow } from '../lib/useNow'
import { CHECK_KINDS, checkState, getOrgChecks, recordOrgCheck, renameOrganization, revokeOrgCheck, setOrgDemo, textProblem, type CheckKind } from '../lib/trust'
import { Alert, Button, Select, TextArea, TextField } from './ui'
import { useDialog } from './dialog'

/** Platform administrators: what was checked, demo marker and name. Reasons and evidence are never shown to the organization. */
export function OrgTrustAdmin({ org, onChanged }: { org: { id: string; name: string; is_demo?: boolean }; onChanged: () => void }) {
  const qc = useQueryClient()
  const dialog = useDialog()
  const now = useNow()
  const checks = useQuery({ queryKey: ['org-checks', org.id], queryFn: () => getOrgChecks(org.id) })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  async function run(what: string, done: string, work: () => Promise<void>): Promise<boolean> {
    if (busy) return false
    setBusy(what); setNotice(null)
    try {
      await work()
      setNotice({ tone: 'success', text: done })
      void qc.invalidateQueries({ queryKey: ['org-checks', org.id] }); onChanged()
      return true
    } catch (err) {
      setNotice({ tone: 'error', text: toAppError(err).message })
      return false
    } finally { setBusy(null) }
  }
  async function ask(title: string, confirmLabel: string, danger: boolean): Promise<string | null> {
    const r = await dialog.prompt({ title, label: 'Reason (10–500 characters, only Worldkin administrators see it)', confirmLabel, danger })
    if (!r) return null
    const problem = textProblem(r)
    if (problem) { setNotice({ tone: 'error', text: problem }); return null }
    return r.trim()
  }

  async function onRecord(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget, f = new FormData(form)
    const evidence = String(f.get('evidence') ?? ''), problem = textProblem(evidence)
    if (problem) return setErrors({ evidence: problem })
    setErrors({})
    if (await run('record', 'Check recorded.', () => recordOrgCheck(org.id, String(f.get('kind')) as CheckKind, evidence.trim(), String(f.get('expires_on') ?? '') || null))) form.reset()
  }
  async function onRename(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const name = String(new FormData(e.currentTarget).get('name') ?? '').trim()
    if (name.length < 2 || name.length > 120) return setErrors({ name: 'Use 2 to 120 characters.' })
    setErrors({})
    if (name === org.name) return
    const reason = await ask(`Rename to “${name}”?`, 'Rename', false)
    if (reason) await run('rename', 'Name changed.', () => renameOrganization(org.id, name, reason))
  }

  return (
    <div className="flex flex-col gap-4">
      <div aria-live="polite" className="empty:hidden">{notice && <Alert tone={notice.tone}>{notice.text}</Alert>}</div>
      <section>
        <h3 className="text-sm font-semibold">Recorded checks</h3>
        {checks.isPending ? <p className="text-sm text-ink-500">Loading…</p>
          : checks.isError ? <p role="alert" className="text-sm text-rose-700">{toAppError(checks.error).message}</p>
          : checks.data.length === 0 ? <p className="text-sm text-ink-500">None. A first approval needs “{CHECK_KINDS.group_confirmed}”.</p>
          : (
            <ul className="mt-1 flex flex-col gap-2 text-sm">
              {checks.data.map((c) => {
                const state = checkState(c, now)
                return (
                  <li key={c.id} className="flex flex-wrap items-start justify-between gap-2">
                    <span className="min-w-0"><strong>{CHECK_KINDS[c.kind]}</strong> · {state} · {formatDateTime(c.reviewed_at)}{c.expires_on ? ` · until ${c.expires_on}` : ''}
                      <span className="block break-words text-ink-700">{c.evidence}</span>
                      {c.revoke_reason && <span className="block break-words text-ink-500">Revoked: {c.revoke_reason}</span>}</span>
                    {state === 'current' && <Button size="sm" variant="secondary" busy={busy === c.id} disabled={!!busy} onClick={async () => {
                      const reason = await ask('Revoke this check?', 'Revoke', true)
                      if (reason) await run(c.id, 'Check revoked.', () => revokeOrgCheck(c.id, reason))
                    }}>Revoke</Button>}
                  </li>
                )
              })}
            </ul>
          )}
      </section>
      {!org.is_demo && (
        <form className="flex flex-col gap-3" onSubmit={(e) => void onRecord(e)} noValidate>
          <Select label="Check" name="kind" defaultValue="group_confirmed" options={Object.entries(CHECK_KINDS).map(([value, label]) => ({ value, label }))} />
          <TextArea label="Evidence seen (private)" name="evidence" maxLength={500} hint="What you saw and where. No identity numbers." error={errors.evidence} />
          <TextField label="Valid until (optional)" name="expires_on" type="date" />
          <div><Button type="submit" size="sm" busy={busy === 'record'} disabled={!!busy}>Record check</Button></div>
        </form>
      )}
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => void onRename(e)} noValidate>
        <TextField label="Name" name="name" defaultValue={org.name} key={org.name} maxLength={120} error={errors.name} />
        <Button type="submit" size="sm" variant="secondary" busy={busy === 'rename'} disabled={!!busy}>Rename</Button>
      </form>
      <div>
        <Button size="sm" variant="secondary" busy={busy === 'demo'} disabled={!!busy} onClick={async () => {
          const on = !org.is_demo
          const reason = await ask(on ? `Mark ${org.name} as demo? “(Demo)” is added to its name and it leaves public statistics.` : `Remove the demo marker from ${org.name}?`, on ? 'Mark as demo' : 'Remove marker', !on)
          if (reason) await run('demo', on ? 'Marked as demo.' : 'Demo marker removed. The name was not changed.', () => setOrgDemo(org.id, on, reason))
        }}>{org.is_demo ? 'Remove demo marker' : 'Mark as demo'}</Button>
      </div>
    </div>
  )
}
