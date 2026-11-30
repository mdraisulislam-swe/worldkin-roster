import { useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toAppError } from '../lib/errors'
import { countryName } from '../lib/geo'
import { districtsOf, regionsOf } from '../lib/places'
import { BLOOD_CHOICES, EMPLOYMENT, canBeDonor, getApplicantBackground, getDetails, hasStudy, hasWork, readDetails, saveDetails, setDonorAvailable, type Details } from '../lib/profileDetails'
import { Alert, Button, Card, Checkbox, ErrorState, LoadingState, Select, TextField } from './ui'
import { useDialog } from './dialog'

/** Optional profile details, and the separate donor choice. Private unless the person says otherwise. */
export function ProfileDetails({ userId, country }: { userId: string; country: string | null }) {
  const q = useQuery({ queryKey: ['profile-details', userId], queryFn: () => getDetails(userId) })
  if (q.isPending) return <LoadingState label="Loading details" />
  if (q.isError) return <ErrorState message={toAppError(q.error).message} onRetry={() => void q.refetch()} />
  return (
    <>
      {/* A new country starts the form again, so no place of the old country stays in it. */}
      <DetailsForm key={`${country}|${JSON.stringify(q.data.details)}`} userId={userId} country={country} saved={q.data.details} />
      <DonorCard userId={userId} on={q.data.donor} ready={canBeDonor(q.data.details, country)} />
    </>
  )
}

function DetailsForm({ userId, country, saved }: { userId: string; country: string | null; saved: Details }) {
  const qc = useQueryClient()
  const [status, setStatus] = useState<string>(saved.employment_status ?? '')
  const [region, setRegion] = useState(saved.region ?? '')
  const [district, setDistrict] = useState(saved.district ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const regions = regionsOf(country), districts = districtsOf(country, region)
  const opts = (l: { code: string; name: string }[], none: string) => [{ value: '', label: none }, ...l.map((p) => ({ value: p.code, label: p.name }))]
  const field = (k: keyof Details, label: string) => <TextField label={label} name={k} defaultValue={saved[k] ?? ''} maxLength={160} error={errors[k]} />

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const r = readDetails(new FormData(e.currentTarget), country)
    if (!r.ok) return setErrors(r.errors)
    setErrors({}); setNotice(null); setBusy(true)
    try {
      await saveDetails(userId, r.value)
      setNotice({ tone: 'success', text: 'Details saved.' })
      void qc.invalidateQueries({ queryKey: ['profile-details', userId] })
    } catch (err) { setNotice({ tone: 'error', text: toAppError(err).message }) } finally { setBusy(false) }
  }

  return (
    <Card className="sm:p-7">
      <h2 className="text-xl font-semibold">More about you <span className="text-sm font-normal text-ink-500">(all optional)</span></h2>
      <form className="mt-4 flex flex-col gap-4" onSubmit={(e) => void onSubmit(e)} noValidate>
        <div aria-live="polite" className="empty:hidden">{notice && <Alert tone={notice.tone}>{notice.text}</Alert>}</div>
        {!country ? <p className="text-sm text-ink-500">Choose and save your country above to add a region.</p> : (
          <fieldset className="grid gap-4 sm:grid-cols-3">
            <legend className="mb-2 text-sm font-medium">Where in {countryName(country)} (never shown to anyone)</legend>
            {regions
              ? <Select label="Division" name="region" value={region} onChange={(e) => { setRegion(e.currentTarget.value); setDistrict('') }} options={opts(regions, 'Not set')} error={errors.region} />
              : <TextField label="State, province or region" name="region" defaultValue={saved.region ?? ''} maxLength={80} error={errors.region} />}
            {regions
              ? <Select label="District" name="district" value={district} onChange={(e) => setDistrict(e.currentTarget.value)} disabled={!region} options={opts(districts ?? [], 'Not set')} error={errors.district} />
              : <TextField label="District" name="district" defaultValue={saved.district ?? ''} maxLength={80} error={errors.district} />}
            <TextField label="City or area" name="area" defaultValue={saved.area ?? ''} maxLength={80} hint="Not your address" error={errors.area} />
          </fieldset>
        )}
        <Select label="Employment status" name="employment_status" value={status} onChange={(e) => setStatus(e.currentTarget.value)} options={[{ value: '', label: 'Not set' }, ...Object.entries(EMPLOYMENT).map(([value, label]) => ({ value, label }))]} />
        {hasStudy(status) && <div className="grid gap-4 sm:grid-cols-2">{field('institution', 'Institution')}{field('department', 'Department')}{field('program', 'Degree or program')}{field('study_level', 'Academic level or semester')}</div>}
        {hasWork(status) && <div className="grid gap-4 sm:grid-cols-2">{field('job_title', 'Job title')}{field('industry', 'Industry')}{field('workplace', 'Workplace (optional)')}</div>}
        <Checkbox label="Show work and study to organizations while my application there is active" name="show_background" defaultChecked={saved.show_background === 'organizations'} />
        <Select label="Blood group" name="blood_group" defaultValue={saved.blood_group ?? ''} error={errors.blood_group}
          options={[{ value: '', label: 'Not set' }, ...BLOOD_CHOICES.map((b) => ({ value: b, label: b === 'unknown' ? 'Unknown / Not sure' : b }))]} />
        <p className="-mt-2 text-xs text-ink-500">Never needed to volunteer, not medically checked, and private. Adding it does not make you a blood donor.</p>
        <Checkbox label="Show my blood group to organizations while my application there is active" name="show_blood_group" defaultChecked={saved.show_blood_group === 'organizations'} />
        <div><Button type="submit" busy={busy}>Save details</Button></div>
      </form>
    </Card>
  )
}

function DonorCard({ userId, on, ready }: { userId: string; on: boolean; ready: boolean }) {
  const qc = useQueryClient()
  const dialog = useDialog()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function change() {
    if (busy) return
    if (!on && !(await dialog.confirm({ title: 'Are you 18 or over, and available as a blood donor?', message: 'This is voluntary and you can turn it off at any time. Nobody sees your name or place: only a rounded number of donors in a district, and only from 5 on. You may receive requests and can decline each one. Your contact is shared only if you accept. Being available does not mean you are medically able to donate.', confirmLabel: 'I am 18 or over and available' }))) return
    setBusy(true); setError(null)
    try { await setDonorAvailable(!on) } catch (err) { setError(toAppError(err).message) } finally { setBusy(false); void qc.invalidateQueries({ queryKey: ['profile-details', userId] }) }
  }
  return (
    <Card className="sm:p-7">
      <h2 className="text-xl font-semibold">Available as a blood donor</h2>
      <p className="mt-1 text-sm text-ink-700">A separate, voluntary choice. Now: <strong>{on ? 'available' : 'not available'}</strong>. Worldkin does not check medical eligibility and is not an emergency service.</p>
      {error && <div className="mt-3"><Alert tone="error">{error}</Alert></div>}
      {!on && !ready && <p className="mt-2 text-sm text-ink-500">Needs Bangladesh, a saved district and a known blood group. Other countries are not supported yet.</p>}
      <div className="mt-3"><Button variant={on ? 'secondary' : 'primary'} busy={busy} disabled={!on && !ready} onClick={() => void change()}>{on ? 'Turn off' : 'Turn on'}</Button></div>
    </Card>
  )
}

/** For organization staff: only what the applicant chose to show. */
export function ApplicantBackground({ applicationId }: { applicationId: string }) {
  const q = useQuery({ queryKey: ['applicant-background', applicationId], queryFn: () => getApplicantBackground(applicationId) })
  if (q.isPending) return null
  if (q.isError) return <p role="alert" className="text-sm text-rose-700">{toAppError(q.error).message}</p>
  const b = q.data
  const work = [b.employment_status && EMPLOYMENT[b.employment_status], b.job_title, b.industry, b.workplace, b.program, b.department, b.institution, b.study_level].filter(Boolean).join(' · ')
  return <>{work && <p className="text-sm text-ink-700"><span className="font-medium">Work and study:</span> {work}</p>}{b.blood_group && <p className="text-sm text-ink-700"><span className="font-medium">Blood group (not checked):</span> {b.blood_group}</p>}</>
}
