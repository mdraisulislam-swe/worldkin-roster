/** Enrolment, verification, cancellation and errors with a mocked Supabase Auth. All keys and codes here are invented. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mfa = vi.hoisted(() => ({
  listFactors: vi.fn(), getAuthenticatorAssuranceLevel: vi.fn(), enroll: vi.fn(), unenroll: vi.fn(), challengeAndVerify: vi.fn(),
}))
vi.mock('./supabase', () => ({ db: () => ({ auth: { mfa } }) }))

import { MFA_INITIAL, cancelEnrollment, getMfaStatus, mfaReducer, nextFactorName, startEnrollment, toMfaError, verifyMfaCode, type Enrollment, type MfaStatus } from './mfa'
import { toAppError } from './errors'

const factor = (id: string, status = 'verified', type = 'totp', name = 'Authenticator 1') => ({ id, status, factor_type: type, friendly_name: name, created_at: '2026-11-30T00:00:00Z', updated_at: '' })
const given = (all: ReturnType<typeof factor>[], level: string | null) => {
  mfa.listFactors.mockResolvedValue({ data: { all, totp: [], phone: [] }, error: null })
  mfa.getAuthenticatorAssuranceLevel.mockResolvedValue({ data: { currentLevel: level, nextLevel: null }, error: null })
}
const KEY = 'INVENTEDKEY', QR = 'data:image/svg+xml;utf-8,<svg/>'
const apiError = (code: string, message = 'raw server text', status = 422) => ({ name: 'AuthApiError', status, code, message })

beforeEach(() => {
  Object.values(mfa).forEach((f) => f.mockReset())
  mfa.unenroll.mockResolvedValue({ data: { id: 'x' }, error: null })
  mfa.enroll.mockResolvedValue({ data: { id: 'new', type: 'totp', totp: { qr_code: QR, secret: KEY, uri: 'otpauth://invented' } }, error: null })
})

describe('status', () => {
  it('anything other than aal2 counts as aal1', async () => {
    given([], null); expect((await getMfaStatus()).level).toBe('aal1')
    given([], 'aal1'); expect((await getMfaStatus()).level).toBe('aal1')
    given([], 'aal2'); expect((await getMfaStatus()).level).toBe('aal2')
  })
  it('separates verified, unfinished app and unfinished other factors', async () => {
    given([factor('a'), factor('b', 'unverified'), factor('c', 'unverified', 'phone')], 'aal2')
    const s = await getMfaStatus()
    expect(s.verified.map((f) => f.id)).toEqual(['a'])
    expect(s.pendingTotpIds).toEqual(['b'])
    expect(s.unexpectedPending.map((f) => f.type)).toEqual(['phone'])
  })
  it('a failed load is an error, never "no authenticators"', async () => {
    mfa.listFactors.mockResolvedValue({ data: null, error: apiError('unexpected_failure', 'db down', 500) })
    await expect(getMfaStatus()).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' })
  })
})

describe('enrolment', () => {
  it('first authenticator: allowed at aal1, returns only the id, QR and key', async () => {
    given([], 'aal1')
    expect(await startEnrollment()).toEqual({ factorId: 'new', qr: QR, key: KEY })
    expect(mfa.enroll).toHaveBeenCalledWith({ factorType: 'totp', friendlyName: 'Authenticator 1' })
  })
  it('second authenticator at aal1 is refused before any request (stolen password)', async () => {
    given([factor('a')], 'aal1')
    await expect(startEnrollment()).rejects.toMatchObject({ code: 'insufficient_aal' })
    expect(mfa.enroll).not.toHaveBeenCalled(); expect(mfa.unenroll).not.toHaveBeenCalled()
  })
  it('second authenticator at aal2 is allowed with a free name', async () => {
    given([factor('a')], 'aal2')
    await startEnrollment()
    expect(mfa.enroll).toHaveBeenCalledWith({ factorType: 'totp', friendlyName: 'Authenticator 2' })
  })
  it('a server refusal (its own aal2 rule) is shown, not bypassed', async () => {
    given([], 'aal1'); mfa.enroll.mockResolvedValue({ data: null, error: apiError('insufficient_aal', 'AAL2 required', 403) })
    await expect(startEnrollment()).rejects.toMatchObject({ code: 'insufficient_aal' })
    expect(mfa.enroll).toHaveBeenCalledTimes(1)
  })
  it('removes only unfinished app enrolments first, never verified or other factors', async () => {
    given([factor('a'), factor('old', 'unverified'), factor('p', 'unverified', 'phone')], 'aal2')
    await startEnrollment()
    expect(mfa.unenroll.mock.calls).toEqual([[{ factorId: 'old' }]])
  })
  it('names', () => expect(nextFactorName(['Authenticator 1', 'Authenticator 3'])).toBe('Authenticator 2'))
})

describe('verification', () => {
  it('sends the chosen factor and code once', async () => {
    mfa.challengeAndVerify.mockResolvedValue({ data: { access_token: 't' }, error: null })
    await verifyMfaCode('a', '123456')
    expect(mfa.challengeAndVerify.mock.calls).toEqual([[{ factorId: 'a', code: '123456' }]])
  })
  for (const bad of ['', '12345', '1234567', '12a456']) {
    it(`"${bad}" is rejected without a request`, async () => {
      await expect(verifyMfaCode('a', bad)).rejects.toMatchObject({ code: 'MFA_CODE_FORMAT' })
      expect(mfa.challengeAndVerify).not.toHaveBeenCalled()
    })
  }
  for (const code of ['mfa_verification_failed', 'mfa_challenge_expired', 'mfa_factor_not_found', 'mfa_verification_rejected', 'mfa_totp_verify_not_enabled']) {
    it(`${code}: a clear message`, async () => {
      mfa.challengeAndVerify.mockResolvedValue({ data: null, error: apiError(code) })
      const err = await verifyMfaCode('a', '123456').catch((e: unknown) => e as Error & { code: string })
      expect(err).toMatchObject({ code })
      expect((err as Error).message).not.toContain('raw server text')
    })
  }
  it('too many attempts and lost connection', async () => {
    mfa.challengeAndVerify.mockResolvedValue({ data: null, error: apiError('over_request_rate_limit', 'x', 429) })
    await expect(verifyMfaCode('a', '123456')).rejects.toMatchObject({ code: 'AUTH_RATE_LIMIT' })
    mfa.challengeAndVerify.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(verifyMfaCode('a', '123456')).rejects.toMatchObject({ code: 'NETWORK' })
  })
})

describe('cancellation', () => {
  it('removes that factor', async () => { await cancelEnrollment('new'); expect(mfa.unenroll).toHaveBeenCalledWith({ factorId: 'new' }) })
  it('reports a failure', async () => {
    mfa.unenroll.mockResolvedValue({ data: null, error: apiError('mfa_factor_not_found', 'x', 404) })
    await expect(cancelEnrollment('new')).rejects.toMatchObject({ code: 'mfa_factor_not_found' })
  })
})

describe('nothing sensitive leaks', () => {
  it('unknown errors never show server text', () => {
    expect(toMfaError(apiError('something_new', `bad ${KEY} otpauth://x 123456`)).message).toBe('Something went wrong. Please try again.')
  })
  it('a full enrolment, wrong code and cancel write nothing to the console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined))
    given([], 'aal1'); mfa.challengeAndVerify.mockResolvedValue({ data: null, error: apiError('mfa_verification_failed') })
    const e = await startEnrollment()
    await verifyMfaCode(e.factorId, '123456').catch(() => undefined)
    await cancelEnrollment(e.factorId)
    for (const s of spies) { expect(s).not.toHaveBeenCalled(); s.mockRestore() }
  })
})

describe('screen state', () => {
  const enrollment: Enrollment = { factorId: 'new', qr: QR, key: KEY }
  const status: MfaStatus = { level: 'aal1', verified: [], pendingTotpIds: [], unexpectedPending: [] }
  const open = mfaReducer({ ...MFA_INITIAL, status }, { type: 'enrollStarted', enrollment })
  it('a wrong code keeps the enrolment open', () => expect(mfaReducer(open, { type: 'failed', message: 'no' })).toMatchObject({ enrollment, error: 'no', busy: false }))
  it('finishing or cancelling removes the QR code and key from memory', () => {
    for (const next of [mfaReducer(open, { type: 'done', notice: 'ok', status: null }), mfaReducer(open, { type: 'cancelled' })]) {
      expect(next.enrollment).toBeNull(); expect(JSON.stringify(next)).not.toContain(KEY)
    }
  })
  it('a failed refresh after success keeps the last known status', () => expect(mfaReducer(open, { type: 'done', notice: 'ok', status: null }).status).toEqual(status))
})

describe('password change on an account with an authenticator', () => {
  it('explains the code step', () => expect(toAppError(apiError('insufficient_aal', 'AAL2 session is required', 401))).toMatchObject({ code: 'INSUFFICIENT_AAL' }))
})
