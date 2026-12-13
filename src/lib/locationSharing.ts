/**
 * Client model for volunteer location sharing (PDF p.6–7). The sharing backend (proposal wk32, not applied) does
 * not exist yet, so the UI can only reach the browser-side states; `SHARING_LIVE` keeps "Start sharing" off.
 * The reducer is the contract the server-backed version must follow: sharing always needs an explicit start,
 * always has an end time, and every stop clears the shared position.
 */
export const SHARING_LIVE = false

export type SharingState = 'off' | 'requested' | 'granted' | 'active' | 'paused' | 'revoked' | 'expired' | 'unavailable'
export type SharingAudience = 'area' | 'applied_orgs' | 'shift'
export const SHARING_DURATIONS_H = [1, 4, 8, 24] as const

export type Sharing = { state: SharingState; audience: SharingAudience | null; endsAt: number | null }
export const SHARING_OFF: Sharing = { state: 'off', audience: null, endsAt: null }

export type SharingEvent =
  | { type: 'request' } | { type: 'granted' } | { type: 'denied' } | { type: 'unavailable' }
  | { type: 'start'; audience: SharingAudience; hours: number; now: number }
  | { type: 'pause' } | { type: 'resume'; now: number } | { type: 'stop' } | { type: 'tick'; now: number }

export function sharingReducer(s: Sharing, e: SharingEvent): Sharing {
  switch (e.type) {
    case 'request': return s.state === 'active' || s.state === 'paused' ? s : { ...SHARING_OFF, state: 'requested' }
    case 'granted': return s.state === 'requested' ? { ...SHARING_OFF, state: 'granted' } : s
    // Permission withdrawn: stop at once and forget the audience and timer.
    case 'denied': return { ...SHARING_OFF, state: 'revoked' }
    case 'unavailable': return s.state === 'active' ? { ...s, state: 'paused' } : { ...SHARING_OFF, state: 'unavailable' }
    case 'start': {
      if (s.state !== 'granted' && s.state !== 'expired') return s
      if (!(SHARING_DURATIONS_H as readonly number[]).includes(e.hours)) return s
      return { state: 'active', audience: e.audience, endsAt: e.now + e.hours * 3_600_000 }
    }
    case 'pause': return s.state === 'active' ? { ...s, state: 'paused' } : s
    case 'resume': return s.state === 'paused' && s.endsAt !== null && e.now < s.endsAt ? { ...s, state: 'active' } : s.state === 'paused' ? { ...SHARING_OFF, state: 'expired' } : s
    case 'stop': return SHARING_OFF
    case 'tick': return (s.state === 'active' || s.state === 'paused') && s.endsAt !== null && e.now >= s.endsAt ? { ...SHARING_OFF, state: 'expired' } : s
  }
}

/** The eight states as the privacy center explains them. */
export const SHARING_STATES: { state: SharingState; title: string; text: string }[] = [
  { state: 'off', title: 'Off', text: 'Nothing is shared. This is where everyone starts.' },
  { state: 'requested', title: 'Permission requested', text: 'We explain first, then your browser asks.' },
  { state: 'granted', title: 'Permission granted', text: 'Your browser may find you. Nothing is shared yet.' },
  { state: 'active', title: 'Sharing active', text: 'A bar on every page shows the audience, time left, Pause and Stop.' },
  { state: 'paused', title: 'Sharing paused', text: 'Hidden now. Resume or stop.' },
  { state: 'revoked', title: 'Permission revoked', text: 'Stopped and cleared right away.' },
  { state: 'expired', title: 'Sharing expired', text: 'The timer ended. Nothing is visible.' },
  { state: 'unavailable', title: 'Location unavailable', text: 'Signal not found. Nothing is shared.' },
]
