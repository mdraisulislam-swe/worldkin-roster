/**
 * Search-engine directive per route. SEO only — it does NOT protect anything: private pages stay
 * protected by sign-in, route guards and row-level security. Public pages return null (no tag).
 */
const PRIVATE_PREFIXES = [
  '/me', '/dashboard', '/orgs', '/org', '/admin', // volunteer, organization and admin workspaces
  '/signin', '/login', '/signup', '/join', '/forgot-password', '/verify-email', '/auth', // account flows
  '/record-check', // records shared by secret link
]

export function robotsFor(pathname: string): string | null {
  const p = pathname.toLowerCase().replace(/\/+$/, '') || '/'
  // Whole-segment match, so '/org' never matches the public '/organizations'.
  return PRIVATE_PREFIXES.some((x) => p === x || p.startsWith(x + '/')) ? 'noindex, nofollow' : null
}

/** Adds, updates or removes <meta name="robots"> in <head>. */
export function applyRobotsMeta(doc: Document, content: string | null) {
  let el = doc.head.querySelector<HTMLMetaElement>('meta[name="robots"]')
  if (!content) { el?.remove(); return }
  if (!el) { el = doc.createElement('meta'); el.name = 'robots'; doc.head.appendChild(el) }
  el.content = content
}
