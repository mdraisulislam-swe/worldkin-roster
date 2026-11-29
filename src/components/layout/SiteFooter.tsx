import { Link } from 'react-router'
import { Icon } from '../Icon'
import { REPOSITORY_URL, SOCIAL_LINKS, type SocialKey } from '../../lib/siteContent'

type Item = { label: string; to?: string }
// Items without `to` have no page yet: shown, but not linked (no invented destinations).
const COLUMNS: { title: string; items: Item[] }[] = [
  { title: 'Discover', items: [
    { label: 'Opportunities', to: '/explore' }, { label: 'Events', to: '/events' }, { label: 'Organizations', to: '/organizations' },
    { label: 'Map', to: '/map' }, { label: 'Stories & media', to: '/media' },
  ] },
  { title: 'For volunteers', items: [
    { label: 'Create an account', to: '/join' }, { label: 'Sign in', to: '/signin' },
    { label: 'Experience passport', to: '/me/record' }, { label: 'Emergency network', to: '/emergency' },
  ] },
  { title: 'For organizations', items: [
    { label: 'Register an organization', to: '/signup?as=organization' }, { label: 'Organization sign in', to: '/signin?as=org' },
    { label: 'How verification works' },
  ] },
  { title: 'Trust & platform', items: [
    { label: 'About Worldkin' }, { label: 'Contact' }, { label: 'FAQ' }, { label: 'Privacy policy' }, { label: 'Terms of service' },
  ] },
]

/** Public site footer: brand + four link columns, then a copyright / source bar. */
export function SiteFooter() {
  return (
    <footer className="bg-forest-900 text-sage-200">
      <div className="mx-auto grid w-full max-w-7xl grid-cols-2 gap-x-6 gap-y-9 px-4 py-12 sm:px-6 md:grid-cols-4 lg:grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))] lg:gap-x-10 lg:px-8 lg:py-14">
        <div className="col-span-2 md:col-span-4 lg:col-span-1 lg:pr-6">
          <Link to="/" className="inline-flex items-center gap-2.5 font-display text-lg font-bold text-white">
            <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-white/10 text-white"><Icon name="users" size={18} /></span>
            Worldkin Roster
          </Link>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-sage-200/85">
            One profile for volunteering, internships and community programmes — with experience confirmed by verified organizations.
          </p>
          <SocialLinks />
          <p className="mt-3 text-xs text-sage-200/60">Social links appear only once official accounts are supplied.</p>
        </div>
        {COLUMNS.map((c) => (
          <nav key={c.title} aria-label={c.title} className="min-w-0">
            <h2 className="text-sm font-semibold text-white">{c.title}</h2>
            <ul className="mt-3.5 flex flex-col gap-2.5 text-sm">
              {c.items.map((i) => (
                <li key={i.label}>
                  {i.to
                    ? <Link to={i.to} className="text-sage-200/85 transition-colors hover:text-white">{i.label}</Link>
                    : <span className="cursor-default text-sage-200/45" title="Page coming soon">{i.label}<span className="sr-only"> (coming soon)</span></span>}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-sm text-sage-200/70 sm:px-6 lg:px-8">
          <p>© 2027 Worldkin Roster</p>
          <a href={REPOSITORY_URL} target="_blank" rel="noreferrer noopener"
            className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sage-200/85 transition-colors hover:text-white">
            <Icon name="github" size={18} />Git repository<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
      </div>
    </footer>
  )
}

/**
 * Official social channels. A channel without an official URL in lib/siteContent.ts is shown dimmed and
 * is not a link, so nothing points to "#" or to an invented account.
 */
function SocialLinks() {
  return (
    <ul aria-label="Official social channels" className="mt-5 flex flex-wrap gap-2">
      {(Object.keys(SOCIAL_LINKS) as SocialKey[]).map((k) => {
        const { label, url } = SOCIAL_LINKS[k]
        return (
          <li key={k}>
            {url ? (
              <a href={url} target="_blank" rel="noreferrer noopener" aria-label={`Worldkin on ${label}`}
                className="grid h-9 w-9 place-items-center rounded-full border border-white/15 text-white/85 transition-colors hover:border-white/40 hover:text-white"><Icon name={k} size={16} /></a>
            ) : (
              <span title={`Official ${label} link — to be supplied by the Worldkin team`}
                className="grid h-9 w-9 cursor-not-allowed place-items-center rounded-full border border-white/10 text-white/35">
                <Icon name={k} size={16} /><span className="sr-only">{label} (link not available yet)</span>
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
