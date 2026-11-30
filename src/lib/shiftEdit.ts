import { fromLocalInput, toLocalInput } from './format'
import { fieldErrors, shiftSchema } from './validation'

type Shift = { title: string | null; starts_at: string; ends_at: string; waitlist_limit: number }
type Value = { title: string | null; waitlist_limit: number; starts_at?: string; ends_at?: string }

/** Why the time cannot be edited, or null. Unknown counts keep it closed. */
export function timeLock(signups: number | null, openOffers: number | null, loading: boolean): string | null {
  if (signups === null || loading) return 'Checking whether the time can still change.'
  if (signups > 0) return 'The time cannot change after volunteers have signed up. Cancel the shift and create a new one instead.'
  if (openOffers === null) return 'We could not check for open offers, so the time cannot be changed right now. Reload the page to try again.'
  if (openOffers > 0) return 'The time cannot change while an offer for this shift is open.'
  return null
}

/** Reads the edit form. An unchanged time is not sent, so saving a label never moves a shift by seconds or a time zone. */
export function readShiftEdit(form: FormData, shift: Shift, timeLocked: boolean): { ok: true; value: Value } | { ok: false; errors: Record<string, string> } {
  const now = { starts_at: toLocalInput(shift.starts_at), ends_at: toLocalInput(shift.ends_at) }
  const raw = {
    title: form.get('title') ?? '', waitlist_limit: form.get('waitlist_limit') ?? '', capacity: 1,
    starts_at: timeLocked ? now.starts_at : String(form.get('starts_at') ?? ''),
    ends_at: timeLocked ? now.ends_at : String(form.get('ends_at') ?? ''),
  }
  const parsed = shiftSchema.safeParse(raw)
  const moved = raw.starts_at !== now.starts_at || raw.ends_at !== now.ends_at
  if (!parsed.success) {
    const errors = fieldErrors(parsed.error)
    if (!moved) { delete errors.starts_at; delete errors.ends_at }
    if (Object.keys(errors).length) return { ok: false, errors }
  }
  if (String(raw.waitlist_limit).trim() === '') return { ok: false, errors: { waitlist_limit: 'Waitlist limit is required' } }
  const title = String(raw.title).trim() || null
  return { ok: true, value: {
    title, waitlist_limit: Number(raw.waitlist_limit),
    ...(moved ? { starts_at: raw.starts_at === now.starts_at ? shift.starts_at : fromLocalInput(raw.starts_at), ends_at: raw.ends_at === now.ends_at ? shift.ends_at : fromLocalInput(raw.ends_at) } : {}),
  } }
}
