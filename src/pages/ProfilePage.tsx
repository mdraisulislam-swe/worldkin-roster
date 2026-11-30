import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { toAppError } from '../lib/errors'
import { fieldErrors, volunteerProfileSchema } from '../lib/validation'
import { getMyPhone, saveMyPhone, updateProfileFull, type ProfileExtra } from '../lib/platform'
import { Alert, Button, Card, ErrorState, LoadingState, PageHeader, Select, TextArea, TextField } from '../components/ui'
import { ImageUpload } from '../components/ImageUpload'
import { Icon } from '../components/Icon'
import { ProfileDetails } from '../components/ProfileDetails'
import { PROFILE_V2_LIVE } from '../lib/profileDetails'
import { COUNTRY_OPTIONS, countryName, isCountryCode } from '../lib/geo'
import { BLOOD_GROUPS, MEDIA_V2_LIVE, getMyBloodGroup, isBloodGroup, removeImage, replaceImage, saveMyBloodGroup, showMediaCard } from '../lib/media'
import { maskEmail } from '../lib/otp'

/** Volunteer profile and account settings. Phone is stored privately (owner and platform admins only). */
export function ProfilePage() {
  const { session, profile, isPlatformAdmin, refresh } = useAuth()
  const uid = session!.user.id
  const qc = useQueryClient()
  const phone = useQuery({ queryKey: ['my-phone', uid], queryFn: () => getMyPhone(uid) })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  if (!profile || phone.isPending) return <LoadingState label="Loading profile" />
  // An empty phone field after a failed load would erase the saved number.
  if (phone.isLoadingError) return <ErrorState message={toAppError(phone.error).message} onRetry={() => void phone.refetch()} />
  const p = profile as typeof profile & ProfileExtra

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const parsed = volunteerProfileSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)))
    if (!parsed.success) return setErrors(fieldErrors(parsed.error))
    setErrors({}); setBusy(true); setNotice(null)
    try {
      const { phone: newPhone, ...pub } = parsed.data
      // Only safe columns are sent; platform_role and suspension are not writable by API roles at all.
      await updateProfileFull(uid, pub)
      await saveMyPhone(uid, newPhone)
      await refresh()
      void qc.invalidateQueries({ queryKey: ['my-phone'] })
      setNotice({ tone: 'success', text: 'Profile saved.' })
    } catch (err) {
      setNotice({ tone: 'error', text: toAppError(err).message })
    } finally {
      setBusy(false)
    }
  }
  // Photo: upload into the caller's own avatars folder, then point the profile at it; the old file goes only after that is saved.
  const photo = () => ({ folder: uid, kind: 'own' as const, old: p.avatar_url, link: (url: string | null) => updateProfileFull(uid, { avatar_url: url }) })
  // A failed reload must not turn a saved photo into an error.
  const reloaded = async <T,>(work: Promise<T>) => { const r = await work; await refresh().catch(() => undefined); return r }
  const savePhoto = (file: File) => reloaded(replaceImage(file, photo()))
  const removePhoto = () => reloaded(removeImage(photo()))

  return (
    <div className="flex flex-col gap-6 [&>*:first-child]:mb-0">
      <PageHeader title="Profile & settings" subtitle="Organizations see this when you apply. Your phone stays private." />
      {p.suspended_at && <div><Alert tone="error">Your account is suspended, so you cannot join, apply or accept offers. The reason is in your <Link className="underline" to="/me/notifications">notifications</Link>.</Alert></div>}
      <div className="grid items-start gap-7 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Card className="sm:p-7">
          {/* Prototype: photo row at the top of the profile form (upload is its own action, outside the form submit). */}
          <div className="mb-4">
            <ImageUpload label="Photo" shape="round" url={p.avatar_url} onSave={savePhoto} onRemove={removePhoto}
              hint="PNG, JPG or WebP · up to 2 MB · optional"
              fallback={<span aria-hidden className="grid h-full w-full place-items-center bg-brand-50 font-display text-2xl font-bold text-brand-700">{profile.full_name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('')}</span>} />
          </div>
          <form className="flex flex-col gap-4" onSubmit={onSubmit} noValidate>
            <div aria-live="polite">{notice && <Alert tone={notice.tone}>{notice.text}</Alert>}</div>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Full name" name="full_name" defaultValue={profile.full_name} autoComplete="name" error={errors.full_name} />
              <TextField label="City (optional)" name="city" defaultValue={profile.city ?? ''} error={errors.city} />
            </div>
            <TextArea label="About you (optional)" name="bio" defaultValue={profile.bio ?? ''} error={errors.bio} />
            <TextField label="Skills (optional)" name="skills" defaultValue={profile.skills.join(', ')} hint="Comma-separated, e.g. first aid, logistics. Some opportunities require a matching skill." error={errors.skills} />
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Languages (optional)" name="languages" defaultValue={(p.languages ?? []).join(', ')} hint="Comma-separated" error={errors.languages} />
              <TextField label="Availability (optional)" name="availability" defaultValue={p.availability ?? ''} placeholder="e.g. weekends, weekday evenings" error={errors.availability} />
            </div>
            <TextField label="Phone (optional, private)" name="phone" type="tel" autoComplete="tel" defaultValue={phone.data ?? ''} error={errors.phone}
              hint="Only you and platform administrators can see this. Never shown to organizations." />
            {/* Fields beyond the prototype: shared with organizations when you apply. */}
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField label="Interests (optional)" name="interests" defaultValue={(p.interests ?? []).join(', ')} hint="Comma-separated, e.g. education, climate" error={errors.interests} />
              <Select label="Country (optional)" name="country_code" defaultValue={profile.country_code ?? ''} error={errors.country_code}
                options={[{ value: '', label: 'Not set' }, ...(profile.country_code && !isCountryCode(profile.country_code) ? [{ value: profile.country_code, label: countryName(profile.country_code) }] : []), ...COUNTRY_OPTIONS]} />
            </div>
            <TextField label="Education (optional)" name="education" defaultValue={p.education ?? ''} error={errors.education} />
            <TextArea label="Experience (optional)" name="experience" defaultValue={p.experience ?? ''} error={errors.experience} />
            <div><Button type="submit" busy={busy}>Save profile</Button></div>
          </form>
        </Card>
        {PROFILE_V2_LIVE && <div className="flex flex-col gap-4 lg:col-start-1"><ProfileDetails userId={uid} country={profile.country_code} /></div>}
        <div className="flex flex-col gap-4">
          <Card>
            <h2 className="mb-2 text-base font-semibold">Account</h2>
            <p className="text-sm text-ink-500">Sign-in email: {maskEmail(session?.user.email ?? '')}</p>
            <p className="mb-2 text-sm text-ink-500">Role: {profile.platform_role === 'platform_admin' ? 'platform admin' : 'volunteer'}</p>
            <ul className="flex flex-col gap-1 text-sm">
              <li><Link className="text-brand-700 underline" to="/forgot-password">Change password (email link)</Link></li>
              <li><Link className="text-brand-700 underline" to="/orgs/new">Register an organization</Link></li>
              <li><Link className="text-brand-700 underline" to="/me/complaints">Private complaints</Link></li>
            </ul>
          </Card>
          {!PROFILE_V2_LIVE && showMediaCard(isPlatformAdmin) && <BloodGroupCard uid={uid} />}
        </div>
      </div>
    </div>
  )
}

/** Optional, private blood group (owner and platform admins only; never shown to organizations or the public). */
function BloodGroupCard({ uid }: { uid: string }) {
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['my-blood-group', uid], queryFn: () => getMyBloodGroup(uid), enabled: MEDIA_V2_LIVE })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const v = String(new FormData(e.currentTarget).get('blood_group') ?? '')
    if (v && !isBloodGroup(v)) return setMsg({ tone: 'error', text: 'Choose one of the listed blood groups.' })
    setBusy(true); setMsg(null)
    try { await saveMyBloodGroup(uid, isBloodGroup(v) ? v : null); await qc.invalidateQueries({ queryKey: ['my-blood-group', uid] }); setMsg({ tone: 'success', text: 'Saved privately.' }) }
    catch (err) { setMsg({ tone: 'error', text: toAppError(err).message }) }
    finally { setBusy(false) }
  }
  return (
    <Card>
      <h2 className="mb-1 text-base font-semibold">Blood group <span className="text-xs font-normal text-ink-500">(optional)</span></h2>
      <p className="mb-3 flex items-start gap-1.5 text-xs text-ink-500"><Icon name="lock" size={12} className="mt-0.5" />Private: only you and Worldkin administrators can see it. It is never shown to organizations or on your public profile.</p>
      {!MEDIA_V2_LIVE ? (
        <p className="text-sm text-ink-700">Not available yet — it needs a database update that is awaiting approval.</p>
      ) : q.isPending ? <LoadingState label="Loading" /> : q.isLoadingError ? <ErrorState message={toAppError(q.error).message} onRetry={() => void q.refetch()} /> : (
        <form className="flex flex-wrap items-end gap-2" onSubmit={onSubmit} key={q.data ?? 'none'}>
          <div className="min-w-0 flex-1"><Select label="Blood group" name="blood_group" defaultValue={q.data ?? ''}
            options={[{ value: '', label: 'Prefer not to say' }, ...BLOOD_GROUPS.map((b) => ({ value: b, label: b }))]} /></div>
          <Button type="submit" size="sm" busy={busy}>Save</Button>
          <span aria-live="polite" className={`w-full text-sm empty:hidden ${msg?.tone === 'error' ? 'text-rose-700' : 'text-emerald-800'}`}>{msg?.text}</span>
        </form>
      )}
    </Card>
  )
}
