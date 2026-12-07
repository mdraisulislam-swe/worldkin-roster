import { useState } from 'react'
import { Link } from 'react-router'
import { Icon } from '../Icon'
import { REPOSITORY_URL, SOCIAL_LINKS, SUPPORT_EMAIL, type SocialKey } from '../../lib/siteContent'

type Item = { label: string; to: string }
const COLUMNS: { title: string; items: Item[] }[] = [
  { title: 'Discover', items: [
    { label: 'Opportunities', to: '/explore' }, { label: 'Events', to: '/events' }, { label: 'Organizations', to: '/organizations' },
    { label: 'Map', to: '/map' }, { label: 'Stories & media', to: '/media' },
  ] },
  { title: 'For volunteers', items: [
    { label: 'Create an account', to: '/join' }, { label: 'Sign in', to: '/signin' },
    { label: 'Experience passport', to: '/me/record' }, { label: 'Emergency network', to: '/emergency' },
    { label: 'Report a concern', to: '/report-concern' },
  ] },
  { title: 'For organizations', items: [
    { label: 'Register an organization', to: '/signup?as=organization' }, { label: 'Organization sign in', to: '/signin?as=org' },
  ] },
]

/** Public site footer: brand + active link columns, then a copyright / source bar. */
export function SiteFooter() {
  return (
    <footer className="bg-forest-900 text-sage-200 [&_a:focus-visible]:outline-white [&_button:focus-visible]:outline-white">
      <div className="wk-wrap grid grid-cols-2 gap-x-6 gap-y-9 py-12 md:grid-cols-3 lg:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))] lg:gap-x-10 lg:py-16">
        <div className="col-span-2 md:col-span-3 lg:col-span-1 lg:pr-6">
          <Link to="/" className="inline-flex items-center gap-2.5 font-display text-lg font-bold text-white">
            <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-white/10 text-white"><Icon name="users" size={18} /></span>
            Worldkin Roster
          </Link>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-sage-200/90">
            One profile for volunteering, internships and community programmes — with experience confirmed by approved organizations.
          </p>
          <ContactEmail />
          <SocialLinks />
        </div>
        {COLUMNS.map((c) => (
          <nav key={c.title} aria-label={c.title} className="min-w-0">
            <h2 className="text-sm font-semibold text-white">{c.title}</h2>
            <ul className="mt-3.5 flex flex-col gap-2.5 text-sm">
              {c.items.map((i) => (
                <li key={i.label}>
                  <Link to={i.to} className="text-sage-200 transition-colors hover:text-white">{i.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-white/15">
        <div className="wk-wrap flex flex-wrap items-center justify-between gap-3 py-5 text-sm text-sage-200/85">
          <p>© 2027 Worldkin Roster</p>
          <a href={REPOSITORY_URL} target="_blank" rel="noreferrer noopener"
            className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sage-200 transition-colors hover:text-white">
            <Icon name="github" size={18} />Git repository<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
      </div>
    </footer>
  )
}

/** Official address: opens the mail app, or copies. */
function ContactEmail() {
  const [note, setNote] = useState('')
  const copy = async () => {
    try { await navigator.clipboard.writeText(SUPPORT_EMAIL); setNote('Copied') } catch { setNote('Could not copy') }
    setTimeout(() => setNote(''), 2500)
  }
  return (
    <div className="mt-5 flex flex-wrap items-center lg:-mr-12">
      <a href={`mailto:${SUPPORT_EMAIL}`} aria-label={`Email Worldkin: ${SUPPORT_EMAIL}`} className="group inline-flex min-h-11 min-w-0 items-center gap-2 text-sm font-medium text-white transition-colors hover:text-sage-200">
        <svg viewBox="0 0 24 24" width={18} height={18} aria-hidden className="shrink-0 text-sage-200 transition-colors group-hover:text-natural-500" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="2.5" /><path d="m3 7 9 6 9-6" /></svg>
        <span className="break-all underline decoration-transparent underline-offset-4 transition-colors group-hover:decoration-natural-500">{SUPPORT_EMAIL}</span>
      </a>
      <button type="button" onClick={() => void copy()} aria-label="Copy email address" title="Copy email address" className="grid h-11 w-10 shrink-0 place-items-center rounded-lg text-sage-200 transition-colors hover:bg-white/10 hover:text-white">
        <svg viewBox="0 0 24 24" width={16} height={16} aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>
      </button>
      <span role="status" className="text-[13px] text-sage-200">{note}</span>
    </div>
  )
}

/** Footer order; any other configured channel follows. Add a platform in `lib/siteContent.ts` (SOCIAL_LINKS + an icon). */
const SOCIAL_ORDER: SocialKey[] = ['linkedin', 'instagram', 'youtube', 'facebook']

/** "Connect with Worldkin": official channels only. A channel shows only once its https URL is set in
 *  `lib/siteContent.ts`; with none set the block is not rendered (no dead placeholders, no fake profiles). */
function SocialLinks() {
  const keys = [...SOCIAL_ORDER, ...(Object.keys(SOCIAL_LINKS) as SocialKey[]).filter((k) => !SOCIAL_ORDER.includes(k))]
  const active = keys.filter((k) => /^https:\/\/[^\s]+$/.test(SOCIAL_LINKS[k].url))
  if (active.length === 0) return null
  return (
    <div className="mt-6">
      <h2 className="text-sm font-semibold text-white">Connect with Worldkin</h2>
      <ul aria-label="Official social channels" className="mt-3 flex flex-wrap gap-2">
        {active.map((k) => {
          const { label, url } = SOCIAL_LINKS[k]
          return (
            <li key={k}>
              <a href={url} target="_blank" rel="noreferrer noopener" aria-label={`Worldkin on ${label} (opens in a new tab)`} title={label}
                className="grid h-10 w-10 place-items-center rounded-full border border-white/25 text-white transition-colors duration-200 hover:border-white/60 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2"><Icon name={k} size={17} /></a>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
