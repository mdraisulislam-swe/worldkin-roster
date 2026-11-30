import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { countOpenOffers, updateShift } from '../lib/api'
import { toAppError } from '../lib/errors'
import { toLocalInput } from '../lib/format'
import { readShiftEdit, timeLock } from '../lib/shiftEdit'
import { Alert, Button, Card, TextField } from './ui'

type Shift = { id: string; title: string | null; starts_at: string; ends_at: string; waitlist_limit: number }

/** Edits an upcoming shift. Its time is closed while anyone has, or is deciding about, a place; the database enforces this. */
export function ShiftEditCard({ shift, signups, onSaved }: { shift: Shift; signups: number | null; onSaved: () => void }) {
  const offers = useQuery({ queryKey: ['shift-open-offers', shift.id], queryFn: () => countOpenOffers(shift.id) })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const lock = timeLock(signups, offers.isError ? null : offers.data ?? null, offers.isPending)

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const parsed = readShiftEdit(new FormData(e.currentTarget), shift, lock !== null)
    if (!parsed.ok) return setErrors(parsed.errors)
    setErrors({}); setFormError(null); setBusy(true)
    try {
      await updateShift(shift.id, parsed.value)
      onSaved()
    } catch (err) {
      setFormError(toAppError(err).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="sm:p-7">
      <h2 className="mb-2 text-xl font-semibold">Edit shift</h2>
      <form className="flex flex-col gap-3" onSubmit={(e) => void onSubmit(e)} noValidate>
        {formError && <Alert tone="error">{formError}</Alert>}
        <TextField label="Label (optional)" name="title" defaultValue={shift.title ?? ''} maxLength={120} error={errors.title} />
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Starts" name="starts_at" type="datetime-local" defaultValue={toLocalInput(shift.starts_at)} disabled={lock !== null} error={errors.starts_at} />
          <TextField label="Ends" name="ends_at" type="datetime-local" defaultValue={toLocalInput(shift.ends_at)} disabled={lock !== null} error={errors.ends_at} />
        </div>
        {lock && <p role="status" className="text-xs text-ink-500">{lock}</p>}
        <TextField label="Waitlist limit" name="waitlist_limit" type="number" min={0} max={500} defaultValue={shift.waitlist_limit} error={errors.waitlist_limit} />
        <div><Button type="submit" busy={busy}>Save changes</Button></div>
      </form>
    </Card>
  )
}
