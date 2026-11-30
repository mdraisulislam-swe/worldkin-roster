/**
 * Remembers, in memory only, whose password-recovery link was opened. Supabase
 * emits PASSWORD_RECOVERY for such a link, so an ordinary signed-in session
 * never unlocks the reset form. A reload forgets it.
 * This is a UI safeguard: the server setting "Secure password change" is the control.
 */
type RecoveryAuth = {
  onAuthStateChange: (callback: (event: string, session: { user: { id: string } } | null) => void) => unknown
}

let userId: string | null = null
const listeners = new Set<() => void>()

function set(next: string | null) {
  if (next === userId) return
  userId = next
  listeners.forEach((l) => l())
}

export const recovery = {
  userId: () => userId,
  clear: () => set(null),
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },
}

/** Registered when the client is created, so the event cannot be missed. */
export function trackRecovery(auth: RecoveryAuth): void {
  auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') set(session?.user.id ?? null)
    else if (session?.user.id !== userId) set(null)
  })
}
