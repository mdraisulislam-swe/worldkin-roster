import { APPROVAL_NOTE, DEMO_NOTE, orgTrust } from '../lib/orgTrust'

const base = 'inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-semibold'

/** The only organization trust label. `compact` is for tight rows next to the organization's name. */
export function OrgTrustBadge({ name, status, compact = false }: { name: string | null | undefined; status: string | null | undefined; compact?: boolean }) {
  const trust = orgTrust(name, status)
  if (!trust) return null
  if (trust === 'demo') return <span className={`${base} bg-amber-100 text-amber-900`} title={DEMO_NOTE}>Demo</span>
  return <span className={`${base} border border-neutral-100 bg-white text-ink-700`} title={APPROVAL_NOTE}>{compact ? 'Approved' : 'Approved to publish'}</span>
}

/** The same status with its explanation in visible text (a title attribute alone is not available on touch screens). */
export function OrgTrustNote({ name, status }: { name: string | null | undefined; status: string | null | undefined }) {
  const trust = orgTrust(name, status)
  return trust ? <>{trust === 'demo' ? DEMO_NOTE : APPROVAL_NOTE}</> : null
}
