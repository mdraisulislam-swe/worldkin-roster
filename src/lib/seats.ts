/** Seat maths shared by capacity indicators. Seats are taken by confirmed participants only. */
export function seatStats(confirmed: number, capacity: number) {
  const cap = Math.max(0, capacity), taken = Math.max(0, Math.min(confirmed, cap))
  const pct = cap === 0 ? 100 : Math.round((taken / cap) * 100)
  return { pct, left: cap - taken, full: taken >= cap }
}

export type ShiftSeats = {
  shift_id: string; title: string | null; starts_at: string; ends_at: string; status: string
  capacity: number; confirmed: number; waitlisted: number; waitlist_limit: number
}
/**
 * Seats of an opportunity across its upcoming scheduled shifts (values from shift_availability; nothing invented).
 * Joining stays enforced server-side (row lock in _join_shift_core); this only decides what the card shows.
 */
export function opportunitySeats(shifts: ShiftSeats[], now: number) {
  const upcoming = shifts
    // Same rule as the server: a shift that has started can no longer be joined or applied for (wk16).
    .filter((s) => s.status === 'scheduled' && new Date(s.starts_at).getTime() > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const capacity = upcoming.reduce((n, s) => n + Math.max(0, s.capacity), 0)
  const confirmed = upcoming.reduce((n, s) => n + Math.max(0, Math.min(s.confirmed, s.capacity)), 0)
  const { pct, left, full } = seatStats(confirmed, capacity)
  const waitlistOpen = full && upcoming.some((s) => s.waitlisted < s.waitlist_limit)
  // Next shift that still has a seat (else the next one), for the card's date and role.
  const next = upcoming.find((s) => s.confirmed < s.capacity) ?? upcoming[0] ?? null
  return { shifts: upcoming.length, capacity, confirmed, left, pct, full: upcoming.length > 0 && full, waitlistOpen, next }
}

/**
 * What the card's button may offer; mirrors apply_to_opportunity (wk16) and _join_shift_core:
 * a free seat → open; seats full but waitlist room → waitlist (both modes); seats and waitlist full → full.
 */
export function seatAction(s: Pick<ReturnType<typeof opportunitySeats>, 'full' | 'waitlistOpen'> | null): 'open' | 'waitlist' | 'full' {
  if (!s?.full) return 'open'
  return s.waitlistOpen ? 'waitlist' : 'full'
}
