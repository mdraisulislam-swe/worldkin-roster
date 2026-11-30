import type { ReactNode } from 'react'
import { Navigate, useLocation, useParams } from 'react-router'
import { useAuth } from './AuthProvider'
import { LoadingState, ErrorState } from '../components/ui'
import { ADMIN_SECURITY_PATH } from '../lib/mfa'
import { AdminCodeGate } from './AdminCodeGate'

/** Signed-in users only. Redirects to sign-in and returns afterwards. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { loading, session } = useAuth()
  const location = useLocation()
  if (loading) return <LoadingState label="Checking your session" />
  // Keep the query string (e.g. a listing being reported); safeNext() still allows same-site paths only.
  if (!session) return <Navigate to={`/signin?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
  return <>{children}</>
}

/** Members of the :orgId organization (optionally admins only). UX gate; RLS is the real gate. */
export function RequireOrgRole({ children, adminOnly = false }: { children: ReactNode; adminOnly?: boolean }) {
  const { orgId = '' } = useParams()
  const { loading, roleIn, isPlatformAdmin } = useAuth()
  if (loading) return <LoadingState label="Checking access" />
  const role = roleIn(orgId)
  const allowed = adminOnly ? role === 'org_admin' : role !== null
  if (!allowed && !isPlatformAdmin) {
    return (
      <ErrorState
        title="No access"
        message={role && adminOnly ? 'Only organization admins can open this page.' : 'You are not a member of this organization.'}
      />
    )
  }
  // Members use their own rights; only someone who is here as a platform administrator is asked for a code.
  return allowed ? <>{children}</> : <AdminCodeGate>{children}</AdminCodeGate>
}

export function RequirePlatformAdmin({ children }: { children: ReactNode }) {
  const { loading, isPlatformAdmin } = useAuth()
  const { pathname } = useLocation()
  if (loading) return <LoadingState label="Checking access" />
  if (!isPlatformAdmin) return <ErrorState title="No access" message="Platform administrators only." />
  // The code page itself must stay reachable; it shows no administrator data.
  return pathname === ADMIN_SECURITY_PATH ? <>{children}</> : <AdminCodeGate>{children}</AdminCodeGate>
}
