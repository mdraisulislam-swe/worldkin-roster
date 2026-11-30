import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { toAppError } from '../lib/errors'
import { leaveOrganization } from '../lib/team'
import { Alert, Button } from './ui'
import { useDialog } from './dialog'

/** Ends the signed-in person's own membership, after a confirmation. */
export function LeaveOrganization({ orgId, name }: { orgId: string; name: string }) {
  const { refresh } = useAuth()
  const dialog = useDialog()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function leave() {
    if (busy) return
    if (!(await dialog.confirm({ title: `Leave ${name}?`, message: 'You lose access to this organization immediately. To return you need a new invite. Your own volunteer records stay.', confirmLabel: 'Leave', danger: true }))) return
    setBusy(true); setError(null)
    try {
      await leaveOrganization(orgId)
    } catch (err) {
      setError(toAppError(err).message); setBusy(false)
      return
    }
    // Left: a failed reload must not look like a failed leave.
    await refresh().catch(() => undefined)
    navigate('/orgs', { replace: true })
  }

  return (
    <>
      <Button variant="secondary" busy={busy} onClick={() => void leave()}>Leave</Button>
      {error && <div className="w-full"><Alert tone="error">{error}</Alert></div>}
    </>
  )
}
