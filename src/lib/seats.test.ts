import { describe, expect, it } from 'vitest'
import { opportunitySeats, seatAction, type ShiftSeats } from './seats'

const NOW = Date.parse('2026-12-01T00:00:00Z')
const shift = (p: Partial<ShiftSeats>): ShiftSeats => ({
  shift_id: Math.random().toString(36), title: 'Packing team', starts_at: '2026-12-05T09:00:00Z', ends_at: '2026-12-05T13:00:00Z',
  status: 'scheduled', capacity: 10, confirmed: 0, waitlisted: 0, waitlist_limit: 0, ...p,
})

describe('opportunitySeats', () => {
  it('sums confirmed seats and capacity over upcoming scheduled shifts only', () => {
    const s = opportunitySeats([
      shift({ confirmed: 4 }),
      shift({ capacity: 10, confirmed: 6, starts_at: '2026-12-06T09:00:00Z', ends_at: '2026-12-06T12:00:00Z' }),
      shift({ confirmed: 9, starts_at: '2026-11-20T09:00:00Z', ends_at: '2026-11-20T12:00:00Z' }), // past
      shift({ confirmed: 9, status: 'cancelled' }),                                                 // cancelled
    ], NOW)
    expect(s).toMatchObject({ shifts: 2, capacity: 20, confirmed: 10, left: 10, pct: 50, full: false })
  })
  it('is full only when every upcoming seat is confirmed, and reports an open waitlist', () => {
    expect(opportunitySeats([shift({ confirmed: 10 })], NOW)).toMatchObject({ full: true, left: 0, waitlistOpen: false })
    expect(opportunitySeats([shift({ confirmed: 10, waitlist_limit: 5, waitlisted: 2 })], NOW)).toMatchObject({ full: true, waitlistOpen: true })
    expect(opportunitySeats([shift({ confirmed: 10, waitlist_limit: 2, waitlisted: 2 })], NOW).waitlistOpen).toBe(false)
  })
  it('picks the next shift that still has a seat for date and role', () => {
    const s = opportunitySeats([
      shift({ title: 'Morning', confirmed: 10, starts_at: '2026-12-02T09:00:00Z', ends_at: '2026-12-02T12:00:00Z' }),
      shift({ title: 'Afternoon', confirmed: 3, starts_at: '2026-12-02T13:00:00Z', ends_at: '2026-12-02T16:00:00Z' }),
    ], NOW)
    expect(s.next?.title).toBe('Afternoon')
  })
  it('never counts more confirmed than capacity, and handles no shifts', () => {
    expect(opportunitySeats([shift({ capacity: 5, confirmed: 7 })], NOW)).toMatchObject({ confirmed: 5, left: 0, full: true })
    expect(opportunitySeats([], NOW)).toMatchObject({ shifts: 0, capacity: 0, full: false, next: null })
  })
  it('ignores a shift that has started but not ended (the server refuses it: WK_SHIFT_STARTED / wk16)', () => {
    const started = shift({ confirmed: 0, starts_at: '2026-11-30T22:00:00Z', ends_at: '2026-12-01T03:00:00Z' })
    expect(opportunitySeats([started], NOW)).toMatchObject({ shifts: 0, full: false })
    expect(opportunitySeats([started, shift({ confirmed: 10 })], NOW)).toMatchObject({ shifts: 1, full: true, waitlistOpen: false })
  })
})

describe('seatAction (K-1: mirrors apply_to_opportunity wk16)', () => {
  it('free seat → open', () => expect(seatAction(opportunitySeats([shift({ confirmed: 3 })], NOW))).toBe('open'))
  it('seats full but waitlist room → waitlist (application mode may still apply)', () =>
    expect(seatAction(opportunitySeats([shift({ confirmed: 10, waitlist_limit: 2, waitlisted: 1 })], NOW))).toBe('waitlist'))
  it('seats and waitlist full → full', () =>
    expect(seatAction(opportunitySeats([shift({ confirmed: 10, waitlist_limit: 2, waitlisted: 2 })], NOW))).toBe('full'))
  it('any upcoming shift with waitlist room keeps it open to the waitlist', () =>
    expect(seatAction(opportunitySeats([shift({ confirmed: 10 }), shift({ confirmed: 10, waitlist_limit: 1, starts_at: '2026-12-07T09:00:00Z', ends_at: '2026-12-07T12:00:00Z' })], NOW))).toBe('waitlist'))
  it('no shifts yet or still loading → open (server accepts; unchanged behaviour)', () => {
    expect(seatAction(opportunitySeats([], NOW))).toBe('open')
    expect(seatAction(null)).toBe('open')
  })
})
