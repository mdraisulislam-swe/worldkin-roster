/**
 * Email-confirmation redirect helpers (pure, unit-tested).
 *
 * Supabase sends the user from the confirmation email back to `emailRedirectTo`
 * ONLY if that URL is on the project's Redirect URL allow-list; otherwise it
 * falls back to the Site URL. Tokens arrive in the URL fragment (#...), which
 * browsers never send to a server; supabase-js stores the session and clears
 * the fragment. Errors (expired / already-used link) arrive the same way.
 */

export const CONFIRM_PATH = '/auth/confirmed'
export const RESET_PATH = '/auth/reset'

/**
 * A password-recovery link lands wherever Supabase allows: the requested
 * /auth/reset, or the Site URL root when that path is not on the Redirect URL
 * allow-list. Either way the user must see the reset form, not a signed-in home
 * page. Returns the path to switch to (keeping the fragment for supabase-js),
 * or null when nothing should change. Only the fragment's "type" is read.
 */
export function recoveryLandingPath(pathname: string, hash: string): string | null {
  if (pathname === RESET_PATH) return null
  const p = new URLSearchParams(hash.replace(/^#/, ''))
  return p.get('type') === 'recovery' && (p.has('access_token') || p.has('error_code')) ? RESET_PATH : null
}

/** Only same-site relative paths (prevents open redirects). */
export function safeNext(next: string | null | undefined, fallback = '/me'): string {
  // Browsers drop tabs and line breaks from a URL, so control characters could hide "//host".
  // eslint-disable-next-line no-control-regex
  return next && next.startsWith('/') && !/^\/[/\\]/.test(next) && !/[\u0000-\u001f\u007f]/.test(next) ? next : fallback
}

export function confirmationRedirectUrl(origin: string, next?: string | null): string {
  const target = safeNext(next, '/me')
  return `${origin}${CONFIRM_PATH}${target === '/me' ? '' : `?next=${encodeURIComponent(target)}`}`
}

export type AuthRedirectError = { code: string; description: string }

/** Reads an auth error that Supabase put in the URL fragment or query string. */
export function readAuthRedirectError(hash: string, search: string): AuthRedirectError | null {
  for (const raw of [hash.replace(/^#/, ''), search.replace(/^\?/, '')]) {
    const p = new URLSearchParams(raw)
    const code = p.get('error_code') ?? p.get('error')
    if (code) return { code, description: p.get('error_description') ?? '' }
  }
  return null
}

/** True when the URL still carries auth data that should never stay visible. */
export function hasAuthFragment(hash: string): boolean {
  return /(^|[#&])(access_token|refresh_token|error_code|error)=/.test(hash)
}

export function authRedirectMessage(err: AuthRedirectError): { title: string; message: string; canResend: boolean } {
  if (err.code === 'otp_expired' || /expired|invalid/i.test(err.description)) {
    return {
      title: 'This confirmation link has expired or was already used',
      message: 'If you already confirmed your email, just sign in. Otherwise enter your email below and we will send a new 6-digit code.',
      canResend: true,
    }
  }
  if (err.code === 'access_denied') {
    return { title: 'Confirmation was not completed', message: 'The link could not be used. Request a new verification code below.', canResend: true }
  }
  return { title: 'We could not confirm your email', message: 'Please try again, or request a new verification code below.', canResend: true }
}

/**
 * New-password rules for the reset form (same limits as sign-up: 8–72
 * characters, the bcrypt maximum Supabase accepts). Returns field errors.
 */
export function newPasswordErrors(password: string, confirm: string): Record<string, string> {
  const errs: Record<string, string> = {}
  if (password.length < 8) errs.password = 'Password must be at least 8 characters'
  else if (password.length > 72) errs.password = 'Password is too long'
  else if (!password.trim()) errs.password = 'Password cannot be only spaces'
  if (confirm !== password) errs.confirm = 'Passwords do not match'
  return errs
}
