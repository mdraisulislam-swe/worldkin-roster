import { useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useParams } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { cancelSignup, getOpportunity, getShiftAvailability, joinShift } from '../lib/api'
import { downloadIcs } from '../lib/calendar'
import { toAppError } from '../lib/errors'
import { useNow } from '../lib/useNow'
import { isUuid } from '../lib/ids'
import { CAUSE_LABELS, MODE_LABELS, formatDateTime, formatShiftWindow, matchingSkills, shiftHours, startsIn } from '../lib/format'
import { pickCardPhotos } from '../lib/causeImages'
import { placeLine } from '../lib/discover'
import { COMPENSATION_LABELS, searchOpportunities, type OpportunityExtra } from '../lib/platform'
import { isDemoOrg } from '../lib/orgTrust'
import { Alert, Button, CapacityMeter, EmptyState, ErrorState, LoadingState, PageHeader, StatusBadge, buttonClass } from '../components/ui'
import { useDialog } from '../components/dialog'
import { ApplyPanel } from '../components/ApplyPanel'
import { CompensationBadge, OrgLogo } from '../components/cards'
import { CoverImage } from '../components/CoverImage'
import { Icon, type IconName } from '../components/Icon'
import { OrgTrustBadge, OrgTrustNote } from '../components/OrgTrustBadge'
import { DiscoverCard } from '../components/explore/DiscoverCard'

const h2 = 'mb-3 text-xl font-bold text-ink-900'

function Fact({ icon, label, children }: { icon: IconName; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 p-4">
      <Icon name={icon} size={18} className="mt-0.5 shrink-0 text-brand-700" />
      <div className="min-w-0">
        <dt className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-500">{label}</dt>
        <dd className="mt-0.5 text-[15px] font-medium text-ink-900">{children}</dd>
      </div>
    </div>
  )
}

/** Opportunity details: the listing, its organization, shifts and the existing sign-up / application flows. */
export function OpportunityPage() {
  const { id = '' } = useParams()
  const { session, profile } = useAuth()
  const location = useLocation()
  const qc = useQueryClient()
  const dialog = useDialog()
  const [notice, setNotice] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null)
  const now = useNow()
  const validId = isUuid(id)

  const opp = useQuery({ queryKey: ['opportunity', id], queryFn: () => getOpportunity(id) })
  const shifts = useQuery({ queryKey: ['availability', id, session?.user.id], enabled: validId, queryFn: () => getShiftAvailability(id) })
  const cause = opp.data?.cause
  const related = useQuery({
    queryKey: ['related-opportunities', cause],
    enabled: !!cause,
    queryFn: () => searchOpportunities({ cause, sort: 'soonest', pageSize: 4 }),
  })
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['availability', id] })
    void qc.invalidateQueries({ queryKey: ['my-signups'] })
  }

  const join = useMutation({
    mutationFn: (shiftId: string) => joinShift(shiftId),
    onSuccess: (r) => {
      setNotice(
        r.status === 'confirmed'
          ? { tone: 'success', text: r.replayed ? 'You were already confirmed for this shift.' : 'You are confirmed for this shift. Add it to your calendar below.' }
          : { tone: 'info', text: `The shift is full — you are #${r.waitlist_position} on the waitlist. You will be promoted automatically if a seat frees up.` },
      )
      refresh()
    },
    onError: (err) => { setNotice({ tone: 'error', text: toAppError(err).message }); refresh() },
  })
  const cancel = useMutation({
    mutationFn: (signupId: string) => cancelSignup(signupId),
    onSuccess: () => { setNotice({ tone: 'success', text: 'Your place was cancelled. If anyone was waiting, they have been promoted.' }); refresh() },
    onError: (err) => setNotice({ tone: 'error', text: toAppError(err).message }),
  })

  if (opp.isPending) return <LoadingState />
  if (opp.isError) {
    const err = toAppError(opp.error)
    // A missing, private or malformed listing is a page of its own (with a heading), not a retryable error.
    if (err.code === 'NOT_FOUND') return (
      <>
        <PageHeader title="Opportunity not available" />
        <EmptyState title="This listing can't be shown">It may have closed, been removed, or the link may be wrong. <Link className="text-brand-700 underline" to="/explore">Explore opportunities</Link></EmptyState>
      </>
    )
    return <ErrorState message={err.message} onRetry={() => opp.refetch()} />
  }
  const o = opp.data as typeof opp.data & OpportunityExtra
  const byApplication = o.selection_mode === 'application'
  const published = o.status === 'published'
  const matches = profile ? matchingSkills(profile.skills, o.skills_wanted) : []
  const place = [o.city, o.country_code].filter(Boolean).join(', ')
  const visibleShifts = shifts.data?.filter((s) => s.status !== 'cancelled' || s.my_status) ?? []
  const upcoming = visibleShifts.filter((s) => s.status === 'scheduled' && new Date(s.starts_at).getTime() > now)
  const nextShift = upcoming[0]
  const openSeats = upcoming.reduce((n, s) => n + Math.max(0, s.open_spots), 0)
  const deadlinePassed = !!o.application_deadline && new Date(o.application_deadline).getTime() <= now
  const backTo = (location.state as { from?: string } | null)?.from?.startsWith('/explore') ? (location.state as { from: string }).from : '/explore'
  const relatedRows = (related.data?.rows ?? []).filter((r) => r.id !== o.id).slice(0, 3)
  const signInHref = `/signin?next=${encodeURIComponent(location.pathname)}`

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setNotice({ tone: 'success', text: 'Link copied — share it with friends who may want to help.' })
    } catch {
      setNotice({ tone: 'error', text: 'Could not copy the link. Copy it from the address bar instead.' })
    }
  }

  // One primary action per page; on small screens a single sticky bar points to it.
  const primary: { to: string; label: string } | { href: string; label: string } | null = !published
    ? null
    : byApplication
      ? !session && !deadlinePassed ? { to: signInHref, label: 'Sign in to apply' } : { href: '#apply', label: deadlinePassed ? 'Applications closed' : 'Apply now' }
      : !session && upcoming.length ? { to: signInHref, label: 'Sign in to join' } : { href: '#shifts', label: upcoming.length ? 'Choose a shift' : 'See shifts' }

  return (
    <div className="pb-24 lg:pb-0">
      <nav aria-label="Breadcrumb" className="mb-4 flex flex-wrap items-center justify-between gap-2 text-sm">
        <ol className="flex min-w-0 flex-wrap items-center gap-1.5 text-ink-500">
          <li><Link className="hover:text-brand-700 hover:underline" to="/explore">Discover</Link></li>
          <li aria-hidden><Icon name="chevron-right" size={14} /></li>
          <li><Link className="hover:text-brand-700 hover:underline" to={`/explore?cause=${o.cause}`}>{CAUSE_LABELS[o.cause]}</Link></li>
          <li aria-hidden className="hidden sm:inline"><Icon name="chevron-right" size={14} /></li>
          <li aria-current="page" className="hidden max-w-xs truncate text-ink-700 sm:inline">{o.title}</li>
        </ol>
        <Link to={backTo} className="inline-flex min-h-9 items-center gap-1 font-medium text-brand-700 hover:underline"><Icon name="chevron-right" size={15} className="rotate-180" />Back to results</Link>
      </nav>

      <CoverImage url={(o as { banner_url?: string | null }).banner_url} cause={o.cause} fallback={pickCardPhotos([o]).get(o.id)} className="mb-6 h-44 rounded-2xl sm:h-64 lg:h-72" />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] xl:gap-12">
        <div className="min-w-0">
          {/* Introduction and organization identity */}
          <header>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-700">{CAUSE_LABELS[o.cause]}</span>
              <CompensationBadge type={o.compensation_type} />
              <span className="inline-flex items-center gap-1 rounded-full border border-neutral-100 bg-white px-2.5 py-0.5 text-xs font-semibold text-ink-700"><Icon name={byApplication ? 'file-text' : 'check'} size={13} />{byApplication ? 'Apply · selection' : 'Instant sign-up'}</span>
              {!published && <StatusBadge status={o.status} />}
            </div>
            <h1 className="mt-3 font-display text-3xl font-extrabold leading-tight tracking-tight text-forest-900 sm:text-4xl">{o.title}</h1>
            {o.organizations && (
              <div className="mt-4 flex items-center gap-3">
                <OrgLogo name={o.organizations.name} url={null} size={44} />
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-semibold text-ink-900">
                    <Link className="hover:text-brand-700 hover:underline" to={`/organizations/${o.organizations.slug}`}>{o.organizations.name}</Link>
                    {(o.organizations.status === 'verified' || isDemoOrg(o.organizations.name)) && <OrgTrustBadge name={o.organizations.name} status={o.organizations.status} />}
                  </p>
                  <p className="text-sm text-ink-500"><OrgTrustNote name={o.organizations.name} status={o.organizations.status} /></p>
                </div>
              </div>
            )}
            <div className="mt-4"><Button variant="secondary" size="sm" onClick={copyLink}><Icon name="external-link" size={15} />Copy link</Button></div>
          </header>

          <div aria-live="polite">{notice && <div className="mt-4"><Alert tone={notice.tone}>{notice.text}</Alert></div>}</div>

          {/* Location, arrangement, schedule, deadline */}
          <dl className="mt-6 grid grid-cols-1 divide-y divide-neutral-100 overflow-hidden rounded-2xl border border-neutral-100 bg-white sm:grid-cols-2 sm:divide-y-0 [&>div]:border-neutral-100 sm:[&>div:nth-child(n+3)]:border-t sm:[&>div:nth-child(even)]:border-l">
            <Fact icon="map-pin" label="Location">{o.is_sensitive ? 'Shared after confirmation' : place || 'Online'}</Fact>
            <Fact icon="globe" label="Work arrangement">{MODE_LABELS[o.mode]}</Fact>
            <Fact icon="calendar" label="Next shift">
              {shifts.isPending ? '…' : nextShift ? `${formatShiftWindow(nextShift.starts_at, nextShift.ends_at)}` : 'None scheduled yet'}
              {upcoming.length > 1 && <span className="block text-sm font-normal text-ink-500">{upcoming.length} upcoming shifts</span>}
            </Fact>
            <Fact icon="clock" label={byApplication ? 'Application deadline' : 'How to join'}>
              {byApplication
                ? o.application_deadline ? (deadlinePassed ? `Closed ${formatDateTime(o.application_deadline)}` : formatDateTime(o.application_deadline)) : 'Rolling — no fixed deadline'
                : 'Join any shift with a free seat'}
            </Fact>
          </dl>

          <section aria-labelledby="about-h" className="mt-10">
            <h2 id="about-h" className={h2}>About this opportunity</h2>
            <p className="whitespace-pre-line text-[16px] leading-relaxed text-ink-700">{o.description}</p>
            {o.is_sensitive && <div className="mt-4"><Alert tone="warning">Sensitive opportunity. Location details are shared only by the coordinator after confirmation.</Alert></div>}
          </section>

          {(o.skills_wanted.length > 0 || o.requirements) && (
            <section aria-labelledby="skills-h" className="mt-10">
              <h2 id="skills-h" className={h2}>Skills and eligibility</h2>
              {o.skills_wanted.length > 0 && (
                <>
                  <ul className="flex flex-wrap gap-2" aria-label="Skills wanted">
                    {o.skills_wanted.map((s) => (
                      <li key={s} className={`rounded-full px-3 py-1 text-sm font-medium ${matches.includes(s) ? 'bg-brand-50 text-brand-800' : 'bg-neutral-100 text-ink-700'}`}>
                        {matches.includes(s) && <Icon name="check" size={13} className="mr-1 inline" />}{s}
                      </li>
                    ))}
                  </ul>
                  {o.requires_skill_match && <p className="mt-2 text-sm text-ink-500">At least one of these skills is required.</p>}
                </>
              )}
              {o.requirements && <p className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-ink-700"><span className="font-semibold text-ink-900">Requirements: </span>{o.requirements}</p>}
              {session && o.skills_wanted.length > 0 && (
                <div className="mt-4">
                  {matches.length > 0 ? (
                    <Alert tone="success">Your profile matches: {matches.join(', ')}.</Alert>
                  ) : (
                    <Alert tone={o.requires_skill_match ? 'warning' : 'info'}>
                      None of your profile skills match{o.requires_skill_match ? ', so you cannot join yet' : ''}.{' '}
                      <Link className="underline" to="/me/profile">Update your skills</Link>
                    </Alert>
                  )}
                </div>
              )}
            </section>
          )}

          <section aria-labelledby="comp-h" className="mt-10">
            <h2 id="comp-h" className={h2}>Compensation</h2>
            {o.compensation_type === 'voluntary'
              ? <p className="text-[15px] text-ink-700">This is an unpaid, voluntary role.</p>
              : <p className="text-[15px] text-ink-700"><span className="font-semibold text-ink-900">{COMPENSATION_LABELS[o.compensation_type]}:</span> {o.compensation_details}</p>}
            {o.moderation_reason && <div className="mt-3"><Alert tone="warning">Closed by Worldkin moderators: {o.moderation_reason}</Alert></div>}
          </section>

          <section id="shifts" aria-labelledby="shifts-h" className="mt-10 scroll-mt-24">
            <h2 id="shifts-h" className={h2}>{byApplication ? 'Shifts' : 'Available shifts'}</h2>
            {byApplication && <p className="mb-3 text-sm text-ink-500">Places are assigned through offers after you apply.</p>}
            {shifts.isPending && <LoadingState label="Loading shifts" />}
            {shifts.isError && <ErrorState message={toAppError(shifts.error).message} onRetry={() => shifts.refetch()} />}
            {shifts.data && visibleShifts.length === 0 && <EmptyState title="No shifts scheduled yet">The organization has not added dates yet.</EmptyState>}
            <ul className="flex flex-col gap-3">
              {/* Hide cancelled shifts unless the viewer had a place on them. */}
              {visibleShifts.map((s) => {
                const started = new Date(s.starts_at).getTime() <= now
                const active = s.my_status === 'confirmed' || s.my_status === 'waitlisted'
                const full = s.open_spots <= 0 && s.waitlisted >= s.waitlist_limit
                return (
                  <li key={s.shift_id} className="rounded-2xl border border-neutral-100 bg-white p-4 sm:p-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0">
                        <p className="font-semibold text-ink-900">{s.title ?? 'Shift'}</p>
                        <p className="text-sm text-ink-500">{formatShiftWindow(s.starts_at, s.ends_at)} · {shiftHours(s.starts_at, s.ends_at)} h</p>
                        {!started && s.status === 'scheduled' && <p className="text-xs font-medium text-brand-800">{startsIn(s.starts_at, now)}</p>}
                      </div>
                      <div className="sm:w-48"><CapacityMeter confirmed={s.confirmed} capacity={s.capacity} waitlisted={s.waitlisted} /></div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {s.my_status && <StatusBadge status={s.my_status} />}
                      {s.status === 'cancelled' ? <StatusBadge status="cancelled" /> : started ? (
                        <span className="text-xs text-ink-500">Started</span>
                      ) : byApplication && !s.my_status ? null : active && session ? (
                        <>
                          <Button variant="ghost" onClick={() => downloadIcs({
                            uid: s.shift_id, title: `${o.title} — ${o.organizations?.name ?? 'Worldkin'}`, startsAt: s.starts_at, endsAt: s.ends_at,
                            description: `Volunteer shift (${s.my_status}). ${window.location.href}`, location: o.is_sensitive ? undefined : place || undefined,
                          })}>Add to calendar</Button>
                          <Button variant="secondary" busy={cancel.isPending && cancel.variables === s.my_signup_id}
                            onClick={async () => {
                              const ok = await dialog.confirm({ title: 'Cancel your place?', message: 'If the shift is full, your seat goes to the first person on the waitlist.', confirmLabel: 'Cancel my place', danger: true })
                              if (ok) cancel.mutate(s.my_signup_id)
                            }}>
                            Cancel my place
                          </Button>
                        </>
                      ) : !published ? (
                        <span className="text-xs text-ink-500">Opportunity closed</span>
                      ) : full ? (
                        <span aria-disabled="true" className="text-xs font-medium text-ink-500">Full · no seats left</span>
                      ) : !session ? (
                        <Link to={signInHref} className={buttonClass({ variant: 'secondary', size: 'sm' })}>Sign in to join</Link>
                      ) : (
                        <Button busy={join.isPending && join.variables === s.shift_id} onClick={() => join.mutate(s.shift_id)}>
                          {s.open_spots > 0 ? 'Join shift' : 'Join waitlist'}
                        </Button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>

          <section aria-labelledby="next-h" className="mt-10">
            <h2 id="next-h" className={h2}>What happens next</h2>
            <ol className="flex flex-col gap-3">
              {(byApplication ? APPLICATION_STEPS : OPEN_STEPS).map((step, i) => (
                <li key={step} className="flex gap-3">
                  <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand-50 text-xs font-bold text-brand-800">{i + 1}</span>
                  <span className="pt-0.5 text-[15px] leading-relaxed text-ink-700">{step}</span>
                </li>
              ))}
            </ol>
            <p className="mt-6 border-t border-neutral-100 pt-4 text-sm text-ink-500">
              Something misleading about this listing (pay, location, organization)?{' '}
              <Link className="text-brand-700 underline" to={`/me/complaints?org=${o.org_id}&opportunity=${o.id}`}>Report it to Worldkin moderators</Link>.
            </p>
          </section>
        </div>

        {/* Apply / join summary. The application form itself is the existing ApplyPanel. */}
        <aside id="apply" className="scroll-mt-24 lg:sticky lg:top-24 lg:self-start">
          <div className="overflow-hidden rounded-2xl border border-neutral-100 bg-white shadow-[0_1px_2px_rgba(20,26,34,0.04)]">
            <div className="h-1.5 bg-brand-700" aria-hidden />
            <div className="p-5">
              <h2 className="text-lg font-bold text-ink-900">{byApplication ? 'Apply for this opportunity' : 'Join a shift'}</h2>
              <dl className="mt-3 divide-y divide-neutral-100 text-sm">
                <div className="flex justify-between gap-4 py-2"><dt className="text-ink-500">Pay</dt><dd className="text-right font-medium text-ink-900">{COMPENSATION_LABELS[o.compensation_type]}</dd></div>
                <div className="flex justify-between gap-4 py-2"><dt className="text-ink-500">Location</dt><dd className="text-right font-medium text-ink-900">{o.is_sensitive ? 'After confirmation' : placeLine(o)}</dd></div>
                <div className="flex justify-between gap-4 py-2"><dt className="text-ink-500">Upcoming shifts</dt><dd className="text-right font-medium text-ink-900">{shifts.isPending ? '…' : upcoming.length}</dd></div>
                {!byApplication && <div className="flex justify-between gap-4 py-2"><dt className="text-ink-500">Open seats</dt><dd className="text-right font-medium text-ink-900">{shifts.isPending ? '…' : openSeats}</dd></div>}
              </dl>
              <div className="mt-4">
                {!published ? (
                  <Alert tone="info">This opportunity is not accepting new volunteers.</Alert>
                ) : byApplication ? (
                  <ApplyPanel opportunityId={o.id} deadline={o.application_deadline} now={now} />
                ) : !shifts.isPending && upcoming.length === 0 ? (
                  <p className="text-sm text-ink-500">No upcoming shifts yet. Check back later for new dates.</p>
                ) : !session ? (
                  <div className="flex flex-col gap-2">
                    <Link to={signInHref} className={buttonClass({ size: 'lg', className: 'w-full' })}>Sign in to join</Link>
                    <Link to="/signup" className={buttonClass({ variant: 'secondary', className: 'w-full' })}>Create a free profile</Link>
                  </div>
                ) : (
                  <a href="#shifts" className={buttonClass({ size: 'lg', className: 'w-full' })}>{upcoming.length ? 'Choose a shift' : 'See shifts'}</a>
                )}
              </div>
            </div>
          </div>
        </aside>
      </div>

      {relatedRows.length > 0 && (
        <section aria-labelledby="related-h" className="mt-14">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <h2 id="related-h" className="text-xl font-bold text-ink-900">More in {CAUSE_LABELS[o.cause]}</h2>
            <Link to={`/explore?cause=${o.cause}`} className="text-sm font-semibold text-brand-700 hover:underline">See all</Link>
          </div>
          <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {relatedRows.map((r) => <li key={r.id}><DiscoverCard o={r} now={now} /></li>)}
          </ul>
        </section>
      )}

      {primary && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-neutral-100 bg-white/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden">
          {'to' in primary
            ? <Link to={primary.to} className={buttonClass({ size: 'lg', className: 'w-full' })}>{primary.label}</Link>
            : <a href={primary.href} className={buttonClass({ size: 'lg', className: 'w-full' })}>{primary.label}</a>}
        </div>
      )}
    </div>
  )
}

const APPLICATION_STEPS = [
  'Sign in and apply with your profile (one active application per opportunity).',
  'The organization reviews applicants and may move you to "under review".',
  'If selected, you receive an offer for a specific shift — accept or decline within 72 hours.',
  'Accepting books your seat safely; if the shift filled meanwhile you join the waitlist in order.',
  'After the shift, organization staff confirm your attendance and hours.',
  'Confirmed hours appear on your certificate and experience passport.',
]
const OPEN_STEPS = [
  'Sign in and join any shift with free seats — no application needed.',
  'If a shift is full you join a first-come waitlist and are promoted automatically when a seat opens.',
  'Add the shift to your calendar; you can cancel before it starts.',
  'After the shift, organization staff confirm your attendance and hours.',
  'Confirmed hours appear on your certificate and experience passport.',
]
