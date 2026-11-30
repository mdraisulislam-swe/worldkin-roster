import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { OtpInput } from '../components/OtpInput'
import { Alert, Button, Card, ErrorState, LoadingState, PageHeader } from '../components/ui'
import { AppError } from '../lib/errors'
import { isCompleteOtp } from '../lib/otp'
import { MFA_INITIAL, adminReturnPath, cancelEnrollment, getMfaStatus, mfaReducer, startEnrollment, toMfaError, verifyMfaCode, type MfaState } from '../lib/mfa'

const UNCONFIRMED = 'The connection was lost, so we do not know whether the code was accepted. Reload this page; if you are signed out, sign in again.'

/**
 * Two-step verification for platform administrators (route /admin/security, behind RequirePlatformAdmin).
 * Once an authenticator is verified, AdminCodeGate sends password-only sessions here. The QR code and key live only in this
 * component's state, never in the query cache, storage, the URL or logs.
 */
export function AdminSecurityPage() {
  const [params] = useSearchParams()
  const [state, dispatch] = useReducer(mfaReducer, MFA_INITIAL)
  const busy = useRef(false)
  const mounted = useRef(true)
  const pendingId = useRef<string | null>(null)
  const verifying = useRef(false)

  const load = useCallback(async () => {
    try {
      const status = await getMfaStatus()
      if (mounted.current) dispatch({ type: 'loaded', status })
    } catch (err) {
      if (mounted.current) dispatch({ type: 'loadFailed', message: toMfaError(err).message })
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    void load()
    return () => {
      mounted.current = false
      // Leaving the page cancels an unfinished enrolment, but never one whose code is being checked right now:
      // it may just have become verified.
      if (pendingId.current && !verifying.current) void cancelEnrollment(pendingId.current).catch(() => undefined)
      pendingId.current = null
    }
  }, [load])

  async function guarded(work: () => Promise<void>) {
    if (busy.current) return
    busy.current = true
    dispatch({ type: 'busy' })
    try { await work() } catch (err) {
      if (mounted.current) dispatch({ type: 'failed', message: toMfaError(err).message })
    } finally { busy.current = false }
  }

  const onStart = () => guarded(async () => {
    const enrollment = await startEnrollment()
    if (!mounted.current) { await cancelEnrollment(enrollment.factorId).catch(() => undefined); return }
    pendingId.current = enrollment.factorId
    dispatch({ type: 'enrollStarted', enrollment })
  })

  const onCancel = () => guarded(async () => {
    const id = pendingId.current
    pendingId.current = null
    // The key leaves the screen even if the server could not be reached; the next attempt cleans up.
    if (id) await cancelEnrollment(id).catch(() => undefined)
    if (mounted.current) { dispatch({ type: 'cancelled' }); await load() }
  })

  const onVerify = (factorId: string, code: string) => guarded(async () => {
    const enrolling = factorId === pendingId.current
    verifying.current = true
    try {
      await verifyMfaCode(factorId, code)
      if (enrolling) pendingId.current = null
    } catch (err) {
      // Without an answer the code may or may not have been accepted: say so instead of guessing.
      if (['TIMEOUT', 'NETWORK'].includes(toMfaError(err).code ?? '')) {
        if (enrolling) pendingId.current = null
        throw new AppError(UNCONFIRMED, 'MFA_UNCONFIRMED', true)
      }
      throw err
    } finally { verifying.current = false }
    const status = await getMfaStatus().catch(() => null)
    if (mounted.current) dispatch({ type: 'done', notice: enrolling ? 'Authenticator added. Your other sessions were signed out.' : 'Code accepted for this session.', status })
  })

  return <SecurityView state={state} returnTo={params.has('next') ? adminReturnPath(params.get('next')) : undefined} onReload={() => void load()} onStart={() => void onStart()} onCancel={() => void onCancel()} onVerify={(id, c) => void onVerify(id, c)} />
}

type ViewProps = { state: MfaState; returnTo?: string; onReload: () => void; onStart: () => void; onCancel: () => void; onVerify: (factorId: string, code: string) => void }

export function SecurityView({ state, returnTo, onReload, onStart, onCancel, onVerify }: ViewProps) {
  const { status, enrollment, busy, error, notice, loadError } = state
  const totp = status?.verified.filter((f) => f.type === 'totp') ?? []
  const needsCode = !!status && status.level !== 'aal2' && totp.length > 0
  return (
    <>
      <PageHeader title="Security" subtitle="Two-step verification for your administrator account. Once an authenticator is set up, the admin area asks for a code after every sign-in." />
      {notice && <div className="mb-4"><Alert tone="success">{notice}</Alert></div>}
      {!status && !loadError && <LoadingState label="Checking your authenticators" />}
      {loadError && <ErrorState title="Security settings could not be loaded" message={loadError} onRetry={onReload} />}
      {status && !loadError && (
        <div className="flex max-w-xl flex-col gap-4">
          {returnTo && status.level !== 'aal2' && <Alert tone="info">{totp.length > 0 ? 'Enter a code to open the administrator page you asked for.' : 'Set up an authenticator app to open the administrator page you asked for.'}</Alert>}
          {returnTo && status.level === 'aal2' && !enrollment && <div><Link to={returnTo} className="inline-flex min-h-11 items-center rounded-lg bg-brand-700 px-4 text-[15px] font-semibold text-white hover:bg-brand-800">Continue</Link></div>}
          {status.unexpectedPending.length > 0 && (
            <Alert tone="warning">An unfinished {status.unexpectedPending.map((f) => f.type).join(', ')} factor exists on this account. If you did not start it, change your password and contact the project owner before continuing.</Alert>
          )}
          <Card>
            <h2 className="font-semibold">Your authenticators</h2>
            {status.verified.length === 0
              ? <p className="mt-2 text-sm text-ink-700">None yet. Your account is protected by your password only.</p>
              : (
                <ul className="mt-2 flex flex-col gap-1 text-sm">
                  {status.verified.map((f) => <li key={f.id}><strong>{f.name}</strong> <span className="text-ink-500">· {f.type === 'totp' ? 'authenticator app' : f.type} · added {new Date(f.createdAt).toLocaleDateString()}</span></li>)}
                </ul>
              )}
            <p className="mt-3 text-sm text-ink-700">This session: {status.level === 'aal2' ? 'password and code' : 'password only'}.</p>
            {totp.length === 1 && status.level === 'aal2' && !enrollment && <p className="mt-2 text-sm text-ink-700">Add a second authenticator on another device, so losing one does not lock you out.</p>}
            {!enrollment && !needsCode && (
              <div className="mt-4 flex flex-col gap-3">
                {error && <Alert tone="error">{error}</Alert>}
                <div><Button type="button" busy={busy} onClick={onStart}>{totp.length === 0 ? 'Set up an authenticator app' : 'Add another authenticator'}</Button></div>
              </div>
            )}
          </Card>
          {enrollment
            ? <EnrollCard key={enrollment.factorId} enrollment={enrollment} busy={busy} error={error} onCancel={onCancel} onVerify={onVerify} />
            : needsCode && <CodeCard factors={totp} busy={busy} error={error} onVerify={onVerify} />}
        </div>
      )}
    </>
  )
}

function CodeForm({ label, hint, busy, error, onSubmit, children }: { label: string; hint: string; busy: boolean; error: string | null; onSubmit: (code: string) => void; children?: React.ReactNode }) {
  const [code, setCode] = useState('')
  const submit = (c: string) => { if (busy || !isCompleteOtp(c)) return; setCode(''); onSubmit(c) }
  return (
    <form className="mt-4 flex flex-col gap-3" autoComplete="off" onSubmit={(e) => { e.preventDefault(); submit(code) }}>
      <p id="mfa-hint" className="text-sm text-ink-700">{hint}</p>
      {error && <Alert tone="error">{error}</Alert>}
      <OtpInput value={code} onChange={setCode} disabled={busy} invalid={!!error} describedBy="mfa-hint" />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={busy} disabled={!isCompleteOtp(code)}>{label}</Button>
        {children}
      </div>
    </form>
  )
}

function EnrollCard({ enrollment, busy, error, onCancel, onVerify }: { enrollment: NonNullable<MfaState['enrollment']>; busy: boolean; error: string | null; onCancel: () => void; onVerify: ViewProps['onVerify'] }) {
  const [showKey, setShowKey] = useState(false)
  return (
    <Card>
      <h2 className="font-semibold">Add an authenticator app</h2>
      <p className="mt-2 text-sm text-ink-700">Scan this with your authenticator app. Never share it: anyone who has it can create your codes. It is shown only now.</p>
      <img src={enrollment.qr} alt="QR code for your authenticator app" width={200} height={200} className="mt-3 rounded-lg border border-neutral-100 bg-white p-2" />
      <div className="mt-3 text-sm">
        {showKey
          ? <p>Setup key: <code className="break-all font-mono">{enrollment.key}</code></p>
          : <Button type="button" variant="ghost" size="sm" onClick={() => setShowKey(true)}>Cannot scan? Show the setup key</Button>}
      </div>
      <CodeForm label="Verify and finish" hint="Then enter the 6-digit code from the app." busy={busy} error={error} onSubmit={(c) => onVerify(enrollment.factorId, c)}>
        <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>Cancel</Button>
      </CodeForm>
    </Card>
  )
}

function CodeCard({ factors, busy, error, onVerify }: { factors: { id: string; name: string }[]; busy: boolean; error: string | null; onVerify: ViewProps['onVerify'] }) {
  const [picked, setPicked] = useState(factors[0].id)
  const id = factors.some((f) => f.id === picked) ? picked : factors[0].id
  return (
    <Card>
      <h2 className="font-semibold">Enter a code</h2>
      {factors.length > 1 && (
        <fieldset className="mt-3 flex flex-col gap-1 text-sm">
          <legend className="font-medium">Which authenticator?</legend>
          {factors.map((f) => <label key={f.id} className="flex min-h-9 items-center gap-2"><input type="radio" name="factor" checked={f.id === id} onChange={() => setPicked(f.id)} />{f.name}</label>)}
        </fieldset>
      )}
      <CodeForm label="Verify" hint="Enter the current 6-digit code from your authenticator app." busy={busy} error={error} onSubmit={(c) => onVerify(id, c)} />
    </Card>
  )
}
