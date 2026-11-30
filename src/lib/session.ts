/**
 * Ending a session. supabase-js RETURNS sign-out errors (it does not throw) and,
 * when the global request fails, keeps the session in this browser. So the result
 * is always checked, and this device is signed out even when the server is unreachable.
 */
export type SignOutResult =
  /** The server did not report a failure. */
  | 'everywhere'
  /** Only this device is signed out; other devices could not be confirmed. */
  | 'this-device'
  /** This browser still holds a session. */
  | 'failed'

type SessionAuth = {
  signOut: (options: { scope: 'global' | 'local' }) => Promise<{ error: unknown }>
  getSession: () => Promise<{ data: { session: unknown } }>
}

export async function signOutSafely(auth: SessionAuth): Promise<SignOutResult> {
  let revoked = false
  try {
    revoked = !(await auth.signOut({ scope: 'global' })).error
  } catch {
    // Same as a returned error: fall back to this device.
  }
  try {
    if (!revoked) await auth.signOut({ scope: 'local' })
  } catch {
    // The check below decides.
  }
  try {
    if ((await auth.getSession()).data.session) return 'failed'
  } catch {
    return 'failed'
  }
  return revoked ? 'everywhere' : 'this-device'
}

export const SIGN_OUT_NOTICE: Record<Exclude<SignOutResult, 'everywhere'>, string> = {
  'this-device': 'You are signed out on this device. We could not confirm that your other devices were signed out. When you are back online, sign in and sign out again to end those sessions.',
  failed: 'We could not sign you out, so this device may still be signed in. Please try again. On a shared device, also clear this site’s data in the browser.',
}

/** True when a signed-in person was replaced by someone else, or signed out. */
export function leftUser(prev: string | null, next: string | null): boolean {
  return prev !== null && prev !== next
}

/** Waits for one person's data; null when someone else (or nobody) is signed in by then, even if it failed. */
export async function ifStillCurrent<T>(userId: string, current: () => string | null, work: PromiseLike<T>): Promise<T | null> {
  try {
    const result = await work
    return current() === userId ? result : null
  } catch (err) {
    if (current() !== userId) return null
    throw err
  }
}
