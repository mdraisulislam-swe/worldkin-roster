import { useEffect, useState, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useAuth } from './AuthProvider'
import { ErrorState, LoadingState } from '../components/ui'
import { ADMIN_SECURITY_PATH, checkAdminStep, gateKey, toMfaError, type AdminStep } from '../lib/mfa'

type Result = { key: string; step: AdminStep } | { key: string; error: string }

/**
 * Asks a platform administrator for their authenticator code before administrator pages open. Use it only where the
 * administrator role is what grants access. This is the convenience half: the database decides (is_platform_admin()).
 * Nothing is shown until the answer for THIS person and THIS session level is known; a failure never opens the page.
 */
export function AdminCodeGate({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const { pathname, search } = useLocation()
  const [result, setResult] = useState<Result | null>(null)
  const [attempt, setAttempt] = useState(0)
  const key = gateKey(session)

  useEffect(() => {
    let current = true
    checkAdminStep().then(
      (step) => { if (current) setResult({ key, step }) },
      (err) => { if (current) setResult({ key, error: toMfaError(err).message }) },
    )
    return () => { current = false }
  }, [key, attempt])

  // An answer for another person or another session level is never reused.
  if (!result || result.key !== key) return <LoadingState label="Checking access" />
  if ('error' in result) return <ErrorState title="Access could not be checked" message={result.error} onRetry={() => { setResult(null); setAttempt((n) => n + 1) }} />
  if (result.step === 'ok') return <>{children}</>
  if (result.step === 'denied') return <ErrorState title="No access" message="The server did not accept this session for administration. Sign out, sign in again and enter a new code." />
  return <Navigate to={`${ADMIN_SECURITY_PATH}?next=${encodeURIComponent(pathname + search)}`} replace />
}
