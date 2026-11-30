/**
 * Authenticator-app (TOTP) enrolment and verification through Supabase Auth MFA.
 *
 * Supabase Auth generates and checks everything. The QR code and key are returned to the caller for one screen only:
 * nothing here stores, logs or caches them, and errors never contain them or the code. This module does NOT enforce
 * MFA: the database decides access (is_platform_admin(); proposal wk19 makes it require a code).
 */
import { db } from './supabase'
import { AppError, toAppError } from './errors'
import { isCompleteOtp } from './otp'

export type MfaFactor = { id: string; name: string; type: string; createdAt: string }
export type MfaStatus = {
  /** Level of THIS session: 'aal2' only after a code was accepted. */
  level: 'aal1' | 'aal2'
  /** Verified factors of any type. */
  verified: MfaFactor[]
  /** Unfinished authenticator-app enrolments (removed before a new one starts). */
  pendingTotpIds: string[]
  /** Unfinished factors of other types: Supabase does not clear these when an authenticator app is verified. */
  unexpectedPending: MfaFactor[]
}
/** Shown once, in memory only. */
export type Enrollment = { factorId: string; qr: string; key: string }

const MESSAGES: Record<string, string> = {
  mfa_verification_failed: 'That code is not correct. Check that your device clock is right and enter the newest code.',
  mfa_verification_rejected: 'The code was rejected and you were signed out. Please sign in again.',
  mfa_challenge_expired: 'This step took too long. Enter a new code.',
  mfa_factor_name_conflict: 'An authenticator with this name already exists. Please try again.',
  too_many_enrolled_mfa_factors: 'The maximum number of authenticators is already set up.',
  insufficient_aal: 'Enter a code from an authenticator you already use first.',
  mfa_totp_enroll_not_enabled: 'Authenticator apps are not enabled for this project.',
  mfa_totp_verify_not_enabled: 'Authenticator apps are not enabled for this project.',
  mfa_factor_not_found: 'This authenticator is no longer available. Please start again.',
  mfa_ip_address_mismatch: 'Your network changed during this step. Please try again.',
}

/** Known MFA errors get a fixed message; anything unknown gets a generic one (never the raw server text). */
export function toMfaError(err: unknown): AppError {
  if (err instanceof AppError) return err
  const code = (err as { code?: unknown } | null)?.code
  if (typeof code === 'string' && MESSAGES[code]) return new AppError(MESSAGES[code], code, true)
  const e = toAppError(err)
  if (['TIMEOUT', 'NETWORK', 'AUTH_RATE_LIMIT', 'SERVICE_UNAVAILABLE'].includes(e.code ?? '')) return e
  return new AppError('Something went wrong. Please try again.', 'MFA_ERROR', true)
}

async function run<T>(call: () => Promise<{ data: T | null; error: unknown }>): Promise<T> {
  let res: { data: T | null; error: unknown }
  try { res = await call() } catch (err) { throw toMfaError(err) }
  if (res.error) throw toMfaError(res.error)
  if (!res.data) throw new AppError('Something went wrong. Please try again.', 'MFA_ERROR', true)
  return res.data
}

export async function getMfaStatus(): Promise<MfaStatus> {
  const mfa = db().auth.mfa
  const list = await run(() => mfa.listFactors())
  const level = await run(() => mfa.getAuthenticatorAssuranceLevel())
  const view = (f: (typeof list.all)[number]): MfaFactor =>
    ({ id: f.id, name: f.friendly_name || 'Authenticator', type: f.factor_type, createdAt: f.created_at })
  const pending = list.all.filter((f) => f.status !== 'verified')
  return {
    level: level.currentLevel === 'aal2' ? 'aal2' : 'aal1',
    verified: list.all.filter((f) => f.status === 'verified').map(view),
    pendingTotpIds: pending.filter((f) => f.factor_type === 'totp').map((f) => f.id),
    unexpectedPending: pending.filter((f) => f.factor_type !== 'totp').map(view),
  }
}

/** The first name of the form "Authenticator N" that is not in use. */
export function nextFactorName(names: string[]): string {
  let n = 1
  while (names.includes(`Authenticator ${n}`)) n++
  return `Authenticator ${n}`
}

/**
 * Starts adding an authenticator app. With one already verified, Supabase requires an 'aal2' session
 * (a code entered in this session); the same rule is checked here first so the user gets a clear step.
 */
export async function startEnrollment(): Promise<Enrollment> {
  const status = await getMfaStatus()
  if (status.verified.length > 0 && status.level !== 'aal2') throw new AppError(MESSAGES.insufficient_aal, 'insufficient_aal')
  for (const id of status.pendingTotpIds) await cancelEnrollment(id)
  const data = await run(() => db().auth.mfa.enroll({ factorType: 'totp', friendlyName: nextFactorName(status.verified.map((f) => f.name)) }))
  return { factorId: data.id, qr: data.totp.qr_code, key: data.totp.secret }
}

/** Removes an unfinished enrolment. Supabase refuses to remove a verified factor without an 'aal2' session. */
export async function cancelEnrollment(factorId: string): Promise<void> {
  await run(() => db().auth.mfa.unenroll({ factorId }))
}

/** Checks a 6-digit code: finishes an enrolment, or raises this session to 'aal2'. */
export async function verifyMfaCode(factorId: string, code: string): Promise<void> {
  if (!isCompleteOtp(code)) throw new AppError('Enter the 6-digit code.', 'MFA_CODE_FORMAT')
  await run(() => db().auth.mfa.challengeAndVerify({ factorId, code }))
}

// ---- administrator code step -----------------------------------------------------------------------------------

export const ADMIN_SECURITY_PATH = '/admin/security'
/** ok = open the page; code = enter a code; enroll = set up an authenticator; denied = the server refuses this session. */
export type AdminStep = 'ok' | 'code' | 'enroll' | 'denied'

/**
 * What an administrator must do. `serverAllows` is the database's own answer.
 * Without any authenticator the area stays open until the database requires a code, so the first set-up is possible.
 */
export function adminStep(status: MfaStatus, serverAllows: boolean): AdminStep {
  if (status.level === 'aal2') return serverAllows ? 'ok' : 'denied'
  if (status.verified.some((f) => f.type === 'totp')) return 'code'
  return serverAllows ? 'ok' : 'enroll'
}

export async function checkAdminStep(): Promise<AdminStep> {
  const status = await getMfaStatus()
  let res: { data: boolean | null; error: unknown }
  try { res = await db().rpc('is_platform_admin') } catch (err) { throw toMfaError(err) }
  if (res.error) throw toMfaError(res.error)
  return adminStep(status, res.data === true)
}

/** The level written in an access token, for display decisions only; the server verifies the token. */
export function tokenLevel(token: string | undefined): 'aal1' | 'aal2' {
  try {
    const part = (token ?? '').split('.')[1].replaceAll('-', '+').replaceAll('_', '/')
    return (JSON.parse(atob(part)) as { aal?: unknown }).aal === 'aal2' ? 'aal2' : 'aal1'
  } catch { return 'aal1' }
}
/** Changes when another person signs in or the session level changes, so an old answer is never reused. */
export function gateKey(session: { access_token?: string; user?: { id: string } } | null): string {
  return `${session?.user?.id ?? 'none'}:${tokenLevel(session?.access_token)}`
}
/** Where to go after the code: only administrator and organization pages of this site. */
export function adminReturnPath(next: string | null): string {
  return next && next.length <= 300 && /^\/(admin|org)(\/[A-Za-z0-9_-]+)*\/?(\?[A-Za-z0-9_=&%.-]*)?$/.test(next) && !next.startsWith(ADMIN_SECURITY_PATH) ? next : '/admin'
}

// ---- screen state (pure, so the rules about the key are testable) ----------------------------------------------

export type MfaState = {
  status: MfaStatus | null
  loadError: string | null
  enrollment: Enrollment | null
  busy: boolean
  error: string | null
  notice: string | null
}
export type MfaAction =
  | { type: 'loaded'; status: MfaStatus }
  | { type: 'loadFailed'; message: string }
  | { type: 'busy' }
  | { type: 'enrollStarted'; enrollment: Enrollment }
  | { type: 'failed'; message: string }
  | { type: 'done'; notice: string; status: MfaStatus | null }
  | { type: 'cancelled' }

export const MFA_INITIAL: MfaState = { status: null, loadError: null, enrollment: null, busy: false, error: null, notice: null }

export function mfaReducer(s: MfaState, a: MfaAction): MfaState {
  switch (a.type) {
    case 'loaded': return { ...s, status: a.status, loadError: null }
    case 'loadFailed': return { ...s, loadError: a.message }
    case 'busy': return { ...s, busy: true, error: null, notice: null }
    case 'enrollStarted': return { ...s, busy: false, enrollment: a.enrollment }
    // A wrong code keeps the enrolment on screen so the user can try the next code.
    case 'failed': return { ...s, busy: false, error: a.message }
    // Finished or cancelled: the QR code and key leave memory immediately.
    case 'done': return { ...s, busy: false, error: null, enrollment: null, notice: a.notice, status: a.status ?? s.status }
    case 'cancelled': return { ...s, busy: false, error: null, enrollment: null, notice: null }
  }
}
