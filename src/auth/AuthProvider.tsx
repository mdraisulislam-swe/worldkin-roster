import { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { toAppError, unwrap } from '../lib/errors'
import type { Enums, Tables } from '../lib/database.types'
import { confirmationRedirectUrl } from '../lib/authRedirect'
import { isExistingAccountSignup } from '../lib/otp'
import { queryClient } from '../lib/queryClient'
import { SIGN_OUT_NOTICE, ifStillCurrent, leftUser, signOutSafely } from '../lib/session'
import { Alert } from '../components/ui'

/** UI routing hint only; never trusted for authorization (roles live in the database). */
export type SignupIntent = 'volunteer' | 'organization'

export type Membership = {
  org_id: string
  role: Enums<'org_role'>
  organization: { name: string; slug: string; status: Enums<'org_status'> } | null
}

type AuthState = {
  loading: boolean
  session: Session | null
  profile: Tables<'profiles'> | null
  memberships: Membership[]
  isPlatformAdmin: boolean
  roleIn: (orgId: string) => Enums<'org_role'> | null
  signIn: (email: string, password: string) => Promise<void>
  signUp: (email: string, password: string, fullName: string, next?: string | null, intent?: SignupIntent) => Promise<{ needsConfirmation: boolean; alreadyRegistered: boolean }>
  verifySignupCode: (email: string, code: string) => Promise<void>
  resendConfirmation: (email: string) => Promise<void>
  signOut: () => Promise<void>
  refresh: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

/**
 * Session + profile + memberships for UI decisions (navigation, guards).
 * UI checks are convenience only — the database enforces every permission.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(supabase !== null)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Tables<'profiles'> | null>(null)
  const [memberships, setMemberships] = useState<Membership[]>([])
  const [signOutNotice, setSignOutNotice] = useState<string | null>(null)
  const userId = useRef<string | null>(null)
  // Changes when a signed-in person leaves, so no mounted page keeps showing their data.
  const [epoch, setEpoch] = useState(0)

  const adoptSession = useCallback((s: Session | null) => {
    const next = s?.user.id ?? null
    if (leftUser(userId.current, next)) {
      queryClient.clear()
      setEpoch((n) => n + 1)
      setProfile(null)
      setMemberships([])
    }
    if (next !== userId.current) setSignOutNotice(null)
    userId.current = next
    setSession(s)
  }, [])

  const loadUserData = useCallback(async (s: Session | null) => {
    // adoptSession already cleared the previous person's data.
    if (!supabase || !s) return
    const uid = s.user.id
    const loaded = await ifStillCurrent(uid, () => userId.current, Promise.all([
      supabase.from('profiles').select('*').eq('id', uid).maybeSingle(),
      supabase.from('org_members').select('org_id, role, organizations(name, slug, status)').eq('user_id', uid),
    ]))
    if (!loaded) return
    const [p, m] = loaded
    setProfile(unwrap(p))
    setMemberships(
      (unwrap(m) ?? []).map((r) => ({ org_id: r.org_id, role: r.role, organization: r.organizations ?? null })),
    )
  }, [])

  useEffect(() => {
    if (!supabase) return
    let active = true
    supabase.auth.getSession()
      .then(async ({ data }) => {
        if (!active) return
        adoptSession(data.session)
        await loadUserData(data.session).catch(() => undefined)
      })
      // An unreachable Auth service must never leave the app stuck on "Checking your session".
      .catch(() => { if (active) adoptSession(null) })
      .finally(() => { if (active) setLoading(false) })
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      adoptSession(s)
      // Defer DB calls out of the auth callback (recommended by supabase-js).
      setTimeout(() => void loadUserData(s).catch(() => undefined), 0)
    })
    return () => {
      active = false
      sub.subscription.unsubscribe()
    }
  }, [loadUserData, adoptSession])

  const value = useMemo<AuthState>(
    () => ({
      loading,
      session,
      profile,
      memberships,
      isPlatformAdmin: profile?.platform_role === 'platform_admin',
      roleIn: (orgId) => memberships.find((m) => m.org_id === orgId)?.role ?? null,
      async signIn(email, password) {
        if (!supabase) throw new Error('Not configured')
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw toAppError(error)
      },
      async signUp(email, password, fullName, next, intent = 'volunteer') {
        if (!supabase) throw new Error('Not configured')
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          // full_name personalises the verification email; signup_intent only routes the UI.
          // The profile trigger ignores any role in metadata, so this cannot grant privileges.
          options: { data: { full_name: fullName, signup_intent: intent }, emailRedirectTo: confirmationRedirectUrl(window.location.origin, next) },
        })
        if (error) throw toAppError(error)
        // Already-registered address: Supabase sends no email, so the UI must not say it did.
        if (isExistingAccountSignup(data.user)) return { needsConfirmation: false, alreadyRegistered: true }
        return { needsConfirmation: !data.session, alreadyRegistered: false }
      },
      async verifySignupCode(email, code) {
        if (!supabase) throw new Error('Not configured')
        // type 'email' = sign-up / email OTP. Password recovery uses 'recovery' and a different email.
        const { error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' })
        if (error) throw toAppError(error)
      },
      async resendConfirmation(email) {
        if (!supabase) throw new Error('Not configured')
        const { error } = await supabase.auth.resend({
          type: 'signup',
          email,
          options: { emailRedirectTo: confirmationRedirectUrl(window.location.origin) },
        })
        if (error) throw toAppError(error)
      },
      async signOut() {
        if (!supabase) return
        setSignOutNotice(null)
        const result = await signOutSafely(supabase.auth)
        if (result !== 'everywhere') setSignOutNotice(SIGN_OUT_NOTICE[result])
      },
      refresh: () => loadUserData(session),
    }),
    [loading, session, profile, memberships, loadUserData],
  )

  return (
    <AuthContext.Provider value={value}>
      <Fragment key={epoch}>{children}</Fragment>
      {signOutNotice && (
        <div className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-lg flex-col gap-2 rounded-xl bg-white p-3 shadow-lg">
          <Alert tone="warning">{signOutNotice}</Alert>
          <button type="button" className="min-h-10 self-end rounded-md px-2.5 text-sm text-ink-700 hover:bg-black/5" onClick={() => setSignOutNotice(null)}>Dismiss</button>
        </div>
      )}
    </AuthContext.Provider>
  )
}

// oxlint-disable-next-line react/only-export-components -- hook co-located with its provider
export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
