import { describe, expect, it } from 'vitest'
import { SHARING_LIVE, SHARING_OFF, sharingReducer as r, type Sharing } from './locationSharing'

const now = 1_000_000
const granted: Sharing = r(r(SHARING_OFF, { type: 'request' }), { type: 'granted' })

describe('location sharing model', () => {
  it('is not live until the backend exists', () => expect(SHARING_LIVE).toBe(false))
  it('needs an explicit request and grant before it can start', () => {
    expect(r(SHARING_OFF, { type: 'start', audience: 'area', hours: 1, now }).state).toBe('off')
    expect(r(SHARING_OFF, { type: 'granted' }).state).toBe('off')
    expect(granted.state).toBe('granted')
  })
  it('always has an end time from the allowed durations', () => {
    expect(r(granted, { type: 'start', audience: 'area', hours: 3, now }).state).toBe('granted')
    expect(r(granted, { type: 'start', audience: 'shift', hours: 4, now })).toEqual({ state: 'active', audience: 'shift', endsAt: now + 4 * 3_600_000 })
  })
  it('pauses, expires, stops and clears on revoke', () => {
    const active = r(granted, { type: 'start', audience: 'area', hours: 1, now })
    expect(r(active, { type: 'pause' }).state).toBe('paused')
    expect(r(active, { type: 'tick', now: now + 3_600_000 })).toEqual({ state: 'expired', audience: null, endsAt: null })
    expect(r(r(active, { type: 'pause' }), { type: 'resume', now: now + 3_600_001 }).state).toBe('expired')
    expect(r(active, { type: 'stop' })).toEqual(SHARING_OFF)
    expect(r(active, { type: 'denied' })).toEqual({ state: 'revoked', audience: null, endsAt: null })
    expect(r(active, { type: 'unavailable' }).state).toBe('paused')
  })
})
