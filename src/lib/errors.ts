/**
 * Central error handling. The database raises stable machine codes
 * ("WK_...") from RPCs and triggers; PostgREST/Postgres raise standard
 * SQLSTATE codes. Both are mapped to one user-facing message here.
 */
export const WK_MESSAGES: Record<string, string> = {
  WK_AUTH_REQUIRED: 'Please sign in to continue.',
  WK_INVALID_INPUT: 'Some of the information is invalid. Please check the form.',
  WK_FORBIDDEN: 'You do not have permission to do that.',
  WK_SHIFT_NOT_FOUND: 'This shift could not be found.',
  WK_SHIFT_NOT_OPEN: 'This shift is not open for sign-ups.',
  WK_SHIFT_CANCELLED: 'This shift has been cancelled.',
  WK_SHIFT_STARTED: 'This shift has already started.',
  WK_SHIFT_NOT_STARTED: 'Attendance can only be recorded after the shift starts.',
  WK_SHIFT_FULL: 'This shift and its waitlist are full.',
  WK_OPPORTUNITY_FULL: 'All upcoming shifts for this opportunity are full, including their waitlists. Check back later in case a place opens.',
  WK_NOT_ELIGIBLE: 'This opportunity requires at least one of its listed skills. Add a matching skill to your profile.',
  WK_ALREADY_SIGNED_UP: 'You already have a place on this shift.',
  WK_DUPLICATE_REQUEST: 'This request was already processed.',
  WK_IDEMPOTENCY_KEY_REUSED: 'Please try again.',
  WK_SCHEDULE_CONFLICT: 'You already have a shift at an overlapping time.',
  WK_CAPACITY_BELOW_CONFIRMED: 'Capacity cannot be lower than the number of confirmed volunteers.',
  WK_SIGNUP_NOT_FOUND: 'This sign-up could not be found.',
  WK_INVALID_STATE: 'This action is not possible in the current state.',
  WK_REASON_REQUIRED: 'Please give a reason.',
  WK_SELF_VERIFICATION: 'You cannot verify your own attendance.',
  WK_ALREADY_RECORDED: 'Attendance has already been recorded and cannot be changed.',
  WK_ATTENDANCE_WINDOW_CLOSED: 'The attendance window (7 days after the shift) has closed.',
  WK_INVALID_HOURS: 'Hours must be more than 0 and no longer than the shift.',
  WK_ORG_NOT_FOUND: 'Organization not found.',
  WK_ORG_NOT_VERIFIED: 'This is not available because the organization is not currently approved (for example, it is suspended).',
  WK_SHIFT_NOT_ENDED: 'This shift has not ended yet.',
  WK_SHIFT_DURING_SUSPENSION: 'This shift was held during a suspension, so only a Worldkin administrator can review its attendance, after the organization is reinstated.',
  WK_EVIDENCE_MISSING: 'Record the check “Group confirmed its representative” before the first approval.',
  WK_ORG_NAME_LOCKED: 'The name cannot be changed after the organization was reviewed. Ask a Worldkin administrator.',
  WK_DEMO_NAME: 'A demo organization’s name must end with “(Demo)”.',
  WK_DEMO_ORG: 'Checks are not recorded for a demo organization.',
  WK_CHECK_NOT_FOUND: 'This check could not be found.',
  WK_VOLUNTEER_UNAVAILABLE: 'This volunteer is not available for offers from your organization.',
  WK_NOT_ACCEPTING: 'This organization is not accepting your application or sign-up at the moment.',
  WK_ALREADY_REPORTED: 'You already have an open report about this person.',
  WK_REPORT_NOT_FOUND: 'This report could not be found.',
  WK_NOTHING_TO_APPEAL: 'There is no decision here that you can appeal.',
  WK_ALREADY_APPEALED: 'This decision was already appealed.',
  WK_APPEAL_NOT_FOUND: 'This appeal could not be found.',
  WK_APPEAL_OUTDATED: 'The decision has changed since this appeal was sent. Decline it, or wait for a new appeal.',
  WK_SHARE_NOT_FOUND: 'This link was already ended.',
  WK_DONOR_INCOMPLETE: 'Save Bangladesh, your district and a known blood group first.',
  WK_DONOR_ADULT: 'Donors must be 18 or over.',
  WK_DONOR_TOO_FEW: 'There are not enough available donors in this district to send a request.',
  WK_DONOR_LIMIT: 'You can have one open request, and three in 30 days.',
  WK_DONOR_REQUEST_NOT_FOUND: 'This request is closed or could not be found.',
  WK_REVIEW_CHANGED: 'The organization changed its details after you opened them. They are shown again; read them before you decide.',
  WK_MODERATION_CONFLICT: 'You are involved in this case, so another administrator must decide. It stays as it is until then.',
  WK_RECIPROCAL_VERIFICATION: 'This volunteer has confirmed your hours before, so another staff member must confirm theirs.',
  WK_WORK_TIME_MISSING: 'Hours cannot be verified: the start and the completion of the work were not both recorded.',
  WK_HOURS_EXCEED_RECORDED: 'These hours are more than the recorded time between start and completion.',
  WK_WORK_NOT_STARTED: 'Mark the start of the work first.',
  WK_ANNOUNCEMENT_LIMIT: 'The daily limit for announcements is reached.',
  WK_ANNOUNCEMENT_NOBODY: 'Nobody has a confirmed place on an upcoming shift here.',
  WK_EVIDENCE_REQUIRED: 'Please describe the supporting evidence.',
  WK_CORRECTION_CONFLICT: 'The hours changed meanwhile. Reload and check the current value.',
  WK_CONFLICT_OF_INTEREST: 'You cannot do this for an organization you belong to.',
  WK_INVALID_TRANSITION: 'That status change is not allowed.',
  WK_SLUG_TAKEN: 'That short name (slug) is already taken.',
  WK_TOO_MANY_PENDING_ORGS: 'You already have 3 organizations awaiting review.',
  WK_ALREADY_INVITED: 'An open invite for this email already exists.',
  WK_TOO_MANY_INVITES: 'This organization has too many open invites.',
  WK_INVITE_NOT_FOUND: 'This invite is not available (it may have expired or been revoked).',
  WK_MEMBER_NOT_FOUND: 'Member not found.',
  WK_LAST_ADMIN: 'An organization must keep at least one active admin.',
  WK_MEMBER_SUSPENDED: 'This person’s account is suspended, so they cannot become an admin.',
  WK_SHIFT_HAS_OFFERS: 'The time cannot change while an offer for this shift is open.',
  WK_FORBIDDEN_ROLE_CHANGE: 'Roles cannot be changed here.',
  WK_IMMUTABLE_FIELD: 'This field cannot be changed.',
  WK_APPEND_ONLY: 'This record cannot be changed.',
  WK_SHIFT_IN_PAST: 'Shifts must start in the future.',
  WK_SHIFT_HAS_SIGNUPS: 'Shift times cannot change after volunteers have signed up.',
  WK_OPPORTUNITY_CLOSED: 'This opportunity is closed.',
  WK_OPPORTUNITY_NOT_FOUND: 'This opportunity could not be found.',
  WK_APPLICATION_REQUIRED: 'This opportunity selects volunteers by application. Apply first — the organization will send you an offer.',
  WK_APPLICATION_NOT_REQUIRED: 'This opportunity has open sign-up. Join a shift directly.',
  WK_APPLICATION_DEADLINE_PASSED: 'The application deadline has passed.',
  WK_ALREADY_APPLIED: 'You already have an active application for this opportunity.',
  WK_APPLICATION_NOT_FOUND: 'This application could not be found.',
  WK_OFFER_NOT_FOUND: 'This offer could not be found.',
  WK_OFFER_EXISTS: 'This applicant already has an open or accepted offer.',
  WK_OFFER_EXPIRED: 'This offer has expired and can no longer be accepted.',
  WK_OFFER_REVOKED: 'The organization withdrew this offer.',
  WK_OFFER_DECLINED: 'This offer was declined.',
  WK_SHIFT_MISMATCH: 'That shift does not belong to this opportunity.',
  WK_ACCOUNT_SUSPENDED: 'Your account is suspended. Contact the Worldkin team if you think this is a mistake.',
  WK_ALREADY_REVIEWED: 'You have already left feedback for this participation.',
  WK_PARTICIPATION_NOT_FOUND: 'Feedback is only possible after verified participation.',
  WK_TOO_MANY_COMPLAINTS: 'You have 5 open complaints. Please wait for a response before filing another.',
  WK_COMPLAINT_NOT_FOUND: 'This complaint could not be found.',
  WK_USER_NOT_FOUND: 'User not found.',
}

const SQLSTATE_MESSAGES: Record<string, string> = {
  '42501': 'You do not have permission to do that.',
  '23505': 'This already exists.',
  '23514': 'Some of the information is invalid. Please check the form.',
  '23P01': 'This conflicts with an existing booking.',
  PGRST301: 'Your session has expired. Please sign in again.',
}

export class AppError extends Error {
  readonly code: string | undefined
  readonly retryable: boolean
  constructor(message: string, code?: string, retryable = false) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.retryable = retryable
  }
}

type Raw = { message?: unknown; code?: unknown; name?: unknown; status?: unknown } | null | undefined

export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err
  const raw = err as Raw
  const message = typeof raw?.message === 'string' ? raw.message : ''
  const code = typeof raw?.code === 'string' ? raw.code : undefined
  const status = typeof raw?.status === 'number' ? raw.status : undefined
  const name = typeof raw?.name === 'string' ? raw.name : ''

  const wk = message.match(/\bWK_[A-Z_]+\b/)?.[0]
  if (wk) return new AppError(WK_MESSAGES[wk] ?? 'The request was rejected.', wk)
  if (code && SQLSTATE_MESSAGES[code]) return new AppError(SQLSTATE_MESSAGES[code], code)
  if (name === 'TimeoutError' || name === 'AbortError' || /did not respond within|timed? ?out/i.test(message)) {
    return new AppError('The service is taking too long to respond. Check your connection and try again in a moment.', 'TIMEOUT', true)
  }
  if (status === 429 || /rate limit|too many requests/i.test(message) || code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') {
    return new AppError('Too many attempts. Please wait a few minutes and try again.', 'AUTH_RATE_LIMIT', true)
  }
  if (/error sending .*email|smtp|email.*(could not|failed).*send/i.test(message)) {
    return new AppError('We could not send the email right now. Please use "Resend" in a few minutes; if it keeps failing, try again later.', 'EMAIL_DELIVERY', true)
  }
  if (err instanceof TypeError || /fetch|network|failed to fetch/i.test(message)) {
    return new AppError('Network problem. Check your connection and try again.', 'NETWORK', true)
  }
  if (/invalid login credentials/i.test(message)) return new AppError('Email or password is incorrect.', 'AUTH_INVALID')
  if (/email not confirmed/i.test(message) || code === 'email_not_confirmed') return new AppError('Please verify your email address first. Enter the code we emailed you, or request a new one below.', 'AUTH_UNCONFIRMED')
  // Changing a password on an account with an authenticator needs a code in this session first.
  if (code === 'insufficient_aal') return new AppError('Enter a code from your authenticator first (Admin → Security), then try again.', 'INSUFFICIENT_AAL')
  if (code === 'otp_expired' || /token has expired or is invalid|otp.*(expired|invalid)/i.test(message)) return new AppError('That code is incorrect or has expired. Check the newest email, or request a new code.', 'AUTH_OTP_INVALID')
  if (/user already registered/i.test(message) || code === 'user_already_exists') return new AppError('An account with this email may already exist. Try signing in instead.', 'AUTH_EXISTS')
  if (status !== undefined && status >= 500) return new AppError('The service is temporarily unavailable. Please try again in a few minutes.', 'SERVICE_UNAVAILABLE', true)
  // Anything else from the database (SQLSTATE or PostgREST code) may name tables or columns: never show its text.
  if (code && /^(?:[0-9A-Z]{5}|PGRST\w+)$/.test(code)) return new AppError('Something went wrong. Please try again.', code, true)
  return new AppError(message || 'Something went wrong. Please try again.', code, true)
}

/** Unwrap a Supabase { data, error } result or throw an AppError. */
export function unwrap<T>(res: { data: T; error: unknown }): T {
  if (res.error) throw toAppError(res.error)
  return res.data
}
