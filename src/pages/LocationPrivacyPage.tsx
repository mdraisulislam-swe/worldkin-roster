import { useState } from 'react'
import { Link } from 'react-router'
import { Icon } from '../components/Icon'
import { buttonClass } from '../components/ui'
import { SHARING_DURATIONS_H, SHARING_LIVE, SHARING_STATES } from '../lib/locationSharing'

type Perm = 'unknown' | 'checking' | 'granted' | 'prompt' | 'denied' | 'unsupported'
const PERM_TEXT: Record<Exclude<Perm, 'unknown' | 'checking'>, string> = {
  granted: 'Your browser allows this site to find you. That only centres the map — nothing is shared.',
  prompt: 'Your browser will ask before this site can find you.',
  denied: 'Your browser blocks location for this site. You can change that in your browser settings.',
  unsupported: 'This browser cannot report its location setting.',
}

const KINDS: [string, string, string][] = [
  ['Public organization places', 'City-level pin for approved organizations. Never a private address.', 'Everyone'],
  ['Public event venues', 'The city area of an event. An exact venue only when the event makes it public. Remote events say Remote.', 'Everyone'],
  ['Approximate availability areas', 'A broad area for volunteers who opt in — shown only when enough people share it. Not a point.', 'Everyone, opt-in'],
  ['Private live location', 'An exact position, shared only during an active shift with the organization running it.', 'Only people you pick'],
]

/** Location privacy center (PDF p.7). Explains the rules; sharing stays off until the reviewed backend exists. */
export function LocationPrivacyPage() {
  const [perm, setPerm] = useState<Perm>('unknown')
  // Reads the browser's setting without triggering a permission prompt.
  const check = async () => {
    if (!navigator.permissions?.query) return setPerm('unsupported')
    setPerm('checking')
    try { setPerm((await navigator.permissions.query({ name: 'geolocation' })).state) } catch { setPerm('unsupported') }
  }
  const h2 = 'font-display text-2xl font-bold text-[#172B27]'
  return (
    <div className="flex min-w-0 flex-col gap-10">
      <nav aria-label="Breadcrumb" className="text-sm"><Link to="/map" className="inline-flex min-h-10 items-center gap-1 font-semibold text-[#0B5148] hover:underline"><Icon name="map" size={16} />Back to the map</Link></nav>
      <header className="max-w-3xl">
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#167C6A]">Location privacy center</p>
        <h1 className="mt-2 font-display text-4xl font-bold leading-tight text-[#172B27] sm:text-5xl">You decide who sees where you are</h1>
        <p className="mt-4 text-lg text-[#586863]">Sharing is off until you turn it on. Allowing your browser to find you is not the same as sharing. Every share will have a timer and a stop button.</p>
      </header>

      <section aria-labelledby="status-h" className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="rounded-2xl border border-[#DCE3DE] bg-white p-6">
          <h2 id="status-h" className="text-xs font-bold uppercase tracking-[0.1em] text-[#586863]">Your sharing status</h2>
          <p className="mt-3 flex items-center gap-2 text-xl font-bold text-[#172B27]"><span className="size-2.5 rounded-full bg-[#586863]" aria-hidden />Off — nothing is shared</p>
          {!SHARING_LIVE && (
            <p className="mt-3 rounded-xl bg-[#F7F8F5] p-4 text-sm text-[#172B27]">
              <strong>Location sharing is not available yet.</strong> Worldkin does not collect or store volunteer locations today. It will only switch on after a reviewed, privacy-first backend is in place, and even then it starts off.
            </p>
          )}
          <h3 className="mt-6 text-sm font-semibold text-[#172B27]">When it launches, you will choose</h3>
          <dl className="mt-2 divide-y divide-[#DCE3DE] text-sm">
            <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 py-2"><dt className="text-[#586863]">Duration</dt><dd>{SHARING_DURATIONS_H.map((h) => `${h} h`).join(' · ')} — it stops by itself</dd></div>
            <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 py-2"><dt className="text-[#586863]">Who can see it</dt><dd>Nobody · an approximate area on the public map · organizations you applied to · an exact location only for an active shift</dd></div>
            <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3 py-2"><dt className="text-[#586863]">Controls</dt><dd>A bar on every page while sharing, with Pause and Stop sharing</dd></div>
          </dl>
        </div>
        <div className="rounded-2xl border border-[#DCE3DE] bg-white p-6">
          <h2 className="text-xs font-bold uppercase tracking-[0.1em] text-[#586863]">Your browser setting</h2>
          <p className="mt-3 text-sm text-[#586863]">Check what your browser allows for this site. This does not ask for, read or send your location.</p>
          <button type="button" onClick={() => void check()} disabled={perm === 'checking'} className={`${buttonClass({ variant: 'secondary' })} mt-4`}><Icon name="locate" size={16} />{perm === 'checking' ? 'Checking…' : 'Check browser setting'}</button>
          <p className="mt-3 min-h-10 text-sm text-[#172B27]" aria-live="polite">{perm !== 'unknown' && perm !== 'checking' && PERM_TEXT[perm]}</p>
          <p className="mt-2 text-xs text-[#586863]">On the map, “Use my location” only centres the map on this device. The position is not saved or sent to Worldkin.</p>
        </div>
      </section>

      <section aria-labelledby="kinds-h">
        <h2 id="kinds-h" className={h2}>Four kinds of location, four kinds of visibility</h2>
        <ul className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {KINDS.map(([t, d, who], i) => (
            <li key={t} className={`flex flex-col rounded-2xl border p-5 ${i === 3 ? 'border-[#0B5148] bg-[#0B5148] text-white' : 'border-[#DCE3DE] bg-white'}`}>
              <h3 className="font-semibold">{t}</h3>
              <p className={`mt-2 flex-1 text-sm ${i === 3 ? 'text-white/85' : 'text-[#586863]'}`}>{d}</p>
              <p className={`mt-4 text-xs font-bold uppercase tracking-[0.08em] ${i === 3 ? 'text-[#D9EFE7]' : 'text-[#167C6A]'}`}>{who}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="states-h">
        <h2 id="states-h" className={h2}>How sharing will behave</h2>
        <p className="mt-2 max-w-2xl text-[#586863]">Every state says what is happening and what is safe. Stopping, revoking permission or reaching the end of the timer clears the shared position at once.</p>
        <ol className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {SHARING_STATES.map((s, i) => (
            <li key={s.state} className="rounded-xl border border-[#DCE3DE] bg-white p-4">
              <p className="text-xs font-bold text-[#167C6A]">{String.fromCharCode(65 + i)} · {s.title}</p>
              <p className="mt-1 text-sm text-[#172B27]">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="safe-h" className="rounded-2xl bg-[#D9EFE7] p-6">
        <h2 id="safe-h" className="text-xs font-bold uppercase tracking-[0.1em] text-[#0B5148]">Safety guidelines</h2>
        <ul className="mt-3 grid gap-2 text-[#172B27] sm:grid-cols-2">
          <li className="flex gap-2"><Icon name="check" size={18} className="mt-0.5 text-[#0B5148]" />Share only with organizations you trust.</li>
          <li className="flex gap-2"><Icon name="check" size={18} className="mt-0.5 text-[#0B5148]" />Pick the shortest time you need.</li>
          <li className="flex gap-2"><Icon name="check" size={18} className="mt-0.5 text-[#0B5148]" />Stop sharing when your shift ends.</li>
          <li className="flex gap-2"><Icon name="check" size={18} className="mt-0.5 text-[#0B5148]" />Report anything that feels wrong from the footer.</li>
        </ul>
      </section>
    </div>
  )
}
