import { Suspense, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { useAuth } from '../../auth/AuthProvider'
import { CONFIRM_PATH, readAuthRedirectError } from '../../lib/authRedirect'
import { useQuery } from '@tanstack/react-query'
import { getUnreadCount } from '../../lib/platform'
import { LoadingState } from '../ui'
import { Icon } from '../Icon'
import { workspaceChrome } from '../../lib/workspace'
import { applyRobotsMeta, robotsFor } from '../../lib/seo'
import { SiteFooter } from './SiteFooter'

const linkCls = ({ isActive }: { isActive: boolean }) =>
  `rounded-lg px-3 py-2 text-[14.5px] font-medium ${isActive ? 'bg-brand-50 text-brand-700' : 'text-ink-700 hover:bg-neutral-100'}`

export function AppShell() {
  const { loading, session, profile, memberships, isPlatformAdmin, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const { pathname } = useLocation()
  // Workspace pages (volunteer, organization, admin) draw their own app shell; see lib/workspace.ts.
  const chrome = workspaceChrome({ pathname, loading, signedIn: !!session, isPlatformAdmin, memberOrgIds: memberships.map((m) => m.org_id) })
  const workspace = chrome !== 'public'
  const uid = session?.user.id
  // Unread count: small HEAD count query, refreshed every minute and on navigation.
  const unreadQ = useQuery({ queryKey: ['unread', uid, pathname], queryFn: () => getUnreadCount(uid!), enabled: !!uid, refetchInterval: 60_000, staleTime: 15_000 })
  const unread = unreadQ.data ?? 0
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  useEffect(() => {
    const up = () => setOnline(true), down = () => setOnline(false)
    window.addEventListener('online', up); window.addEventListener('offline', down)
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down) }
  }, [])
  const mainRef = useRef<HTMLElement>(null)
  const firstRender = useRef(true)
  // After client-side navigation, move focus to the new page content so keyboard
  // and screen-reader users start at the top of it (not on the old link).
  useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return }
    // Workspace pages render their own <main id="main"> inside the shell.
    ;(document.getElementById('main') ?? mainRef.current)?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [pathname])
  // A confirmation link that fails (expired / already used) may land on any page,
  // e.g. the Site URL root. Route it to the confirmation page, which explains it.
  useEffect(() => {
    if (pathname !== CONFIRM_PATH && pathname !== '/auth/reset' && readAuthRedirectError(window.location.hash, '')) {
      navigate(CONFIRM_PATH + window.location.hash, { replace: true })
    }
  }, [pathname, navigate])
  // Private and account pages ask search engines not to index them (SEO only; access is enforced elsewhere).
  useEffect(() => { applyRobotsMeta(document, robotsFor(pathname)) }, [pathname])
  // Tab title follows the page heading (pages load lazily, so watch for it),
  // letting screen-reader and multi-tab users know where they are.
  useEffect(() => {
    const main = mainRef.current
    if (!main) return
    const sync = () => {
      const h1 = main.querySelector('h1')?.textContent?.trim()
      document.title = pathname === '/' || !h1 ? 'Worldkin Roster — Everyone is kin.' : h1 + ' · Worldkin Roster'
    }
    sync()
    const obs = new MutationObserver(sync)
    obs.observe(main, { childList: true, subtree: true, characterData: true })
    return () => obs.disconnect()
  }, [pathname])

  // Signed-in header: unchanged from before the pre-login navbar redesign.
  const signedInNav = (
    <>
      <NavLink to="/explore" className={linkCls} onClick={() => setOpen(false)}>Explore</NavLink>
      <NavLink to="/events" className={linkCls} onClick={() => setOpen(false)}>Events</NavLink>
      <NavLink to="/organizations" end className={linkCls} onClick={() => setOpen(false)}>Organizations</NavLink>
      <NavLink to="/map" className={linkCls} onClick={() => setOpen(false)}>Map</NavLink>
      {session && <NavLink to="/me" className={linkCls} onClick={() => setOpen(false)}>My dashboard</NavLink>}
      {session && (
        <NavLink to="/orgs" className={linkCls} onClick={() => setOpen(false)}>
          My organizations{memberships.length ? ` (${memberships.length})` : ''}
        </NavLink>
      )}
      {isPlatformAdmin && <NavLink to="/admin" className={linkCls} onClick={() => setOpen(false)}>Admin</NavLink>}
    </>
  )
  // Public site sections (prototype order).
  const nav = (
    <>
      <NavLink to="/explore" className={linkCls} onClick={() => setOpen(false)}>Discover</NavLink>
      <NavLink to="/events" className={linkCls} onClick={() => setOpen(false)}>Events</NavLink>
      <NavLink to="/organizations" end className={linkCls} onClick={() => setOpen(false)}>Organizations</NavLink>
      <NavLink to="/map" className={linkCls} onClick={() => setOpen(false)}>Map</NavLink>
      <NavLink to="/media" className={linkCls} onClick={() => setOpen(false)}>Stories</NavLink>
      <NavLink to="/about" className={linkCls} onClick={() => setOpen(false)}>About</NavLink>
    </>
  )

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:shadow">
        Skip to main content
      </a>
      {!workspace && session && <header className="sticky top-0 z-40 border-b border-neutral-100 bg-surface/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link to="/" className="flex shrink-0 items-center gap-2.5 font-display text-lg font-bold text-forest-900">
            <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-brand-700 text-white"><Icon name="users" size={18} /></span>
            <span>Worldkin Roster</span>
          </Link>
          {/* Six or seven links do not fit a tablet: the menu button is used below xl. */}
          <nav aria-label="Primary" className="hidden items-center gap-1 xl:flex">{signedInNav}</nav>
          <div className="hidden items-center gap-2 xl:flex">
            {session ? (
              <>
                <Link to="/me/notifications" className="relative grid h-10 w-10 place-items-center rounded-lg text-ink-700 hover:bg-neutral-100" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}>
                  <Icon name="bell" />
                  {unread > 0 && <span aria-hidden className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-rose-600 px-1 text-center text-[10px] font-semibold leading-4 text-white">{unread > 9 ? '9+' : unread}</span>}
                </Link>
                <Link to="/me/profile" className="max-w-40 truncate text-sm text-ink-700 hover:underline">{profile?.full_name ?? 'Profile'}</Link>
                <button type="button" className="rounded-md px-2.5 py-1.5 text-sm text-ink-700 hover:bg-black/5"
                  onClick={async () => { await signOut(); navigate('/') }}>
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link to="/signin" className="rounded-lg px-3 py-2 text-[14.5px] font-medium text-brand-700 hover:bg-brand-50">Sign in</Link>
                <Link to="/join" className="rounded-lg bg-brand-700 px-4 py-2 text-[14.5px] font-semibold text-white hover:bg-brand-800">Join</Link>
              </>
            )}
          </div>
          <button type="button" className="grid h-10 w-10 place-items-center rounded-lg border border-neutral-100 bg-white xl:hidden"
            aria-expanded={open} aria-controls="mobile-nav" aria-label={open ? 'Close menu' : 'Menu'} onClick={() => setOpen((v) => !v)}>
            <Icon name={open ? 'x' : 'menu'} />
          </button>
        </div>
        {open && (
          <nav id="mobile-nav" aria-label="Mobile" className="flex flex-col gap-1 border-t border-black/10 px-4 py-3 xl:hidden">
            {signedInNav}
            {session ? (
              <>
                <NavLink to="/me/notifications" className={linkCls} onClick={() => setOpen(false)}>Notifications{unread ? ` (${unread})` : ''}</NavLink>
                <NavLink to="/me/profile" className={linkCls} onClick={() => setOpen(false)}>Profile</NavLink>
                <button type="button" className="rounded-md px-2.5 py-1.5 text-left text-sm text-ink-700"
                  onClick={async () => { setOpen(false); await signOut(); navigate('/') }}>Sign out</button>
              </>
            ) : (
              <>
                <NavLink to="/signin" className={linkCls} onClick={() => setOpen(false)}>Sign in</NavLink>
                <NavLink to="/join" className={linkCls} onClick={() => setOpen(false)}>Join</NavLink>
              </>
            )}
          </nav>
        )}
      </header>}
      {!workspace && !session && <header className="sticky top-0 z-40 border-b border-neutral-100 bg-surface/90 backdrop-blur-md">
        {/* Full-width header: brand left, sections centred, account actions right (3-column grid on desktop). */}
        <div className="mx-auto flex h-16 w-full max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:grid lg:h-[72px] lg:grid-cols-[1fr_auto_1fr] lg:px-8 xl:px-12">
          <Link to="/" className="flex shrink-0 items-center gap-2.5 justify-self-start font-display text-lg font-bold text-forest-900">
            <span className="grid h-8 w-8 place-items-center rounded-[9px] bg-brand-700 text-white"><Icon name="users" size={18} /></span>
            <span>Worldkin Roster</span>
          </Link>
          <nav aria-label="Primary" className="hidden items-center gap-0.5 lg:flex xl:gap-1.5">{nav}</nav>
          <div className="ml-auto hidden items-center gap-2 justify-self-end sm:flex lg:ml-0">
            <Link to="/signin" className="inline-flex min-h-10 items-center rounded-lg px-3.5 text-[14.5px] font-semibold text-brand-700 hover:bg-brand-50">Sign in</Link>
            <Link to="/join" className="inline-flex min-h-10 items-center rounded-lg bg-brand-700 px-5 text-[14.5px] font-semibold text-white hover:bg-brand-800">Join</Link>
          </div>
          <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-neutral-100 bg-white lg:hidden"
            aria-expanded={open} aria-controls="mobile-nav" aria-label={open ? 'Close menu' : 'Menu'} onClick={() => setOpen((v) => !v)}>
            <Icon name={open ? 'x' : 'menu'} />
          </button>
        </div>
        {open && (
          <nav id="mobile-nav" aria-label="Mobile" className="mx-auto flex w-full max-w-[1440px] flex-col gap-1 border-t border-neutral-100 px-4 py-3 sm:px-6 lg:hidden [&>a]:min-h-11 [&>a]:flex [&>a]:items-center [&>span]:min-h-11 [&>span]:flex [&>span]:items-center">
            {nav}
            <div className="mt-2 grid grid-cols-2 gap-2 border-t border-neutral-100 pt-3 sm:hidden">
              <Link to="/signin" onClick={() => setOpen(false)} className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[#d5d9d2] bg-white text-[15px] font-semibold text-ink-900">Sign in</Link>
              <Link to="/join" onClick={() => setOpen(false)} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-brand-700 text-[15px] font-semibold text-white hover:bg-brand-800">Join</Link>
            </div>
          </nav>
        )}
      </header>}
      {!online && (
        <div role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-900">
          You are offline. You can keep browsing what is loaded; changes will need a connection. The page updates automatically when you are back online.
        </div>
      )}
      {workspace ? (
        <section ref={mainRef} className="flex flex-1 flex-col">
          <Suspense fallback={<LoadingState />}>
            <Outlet />
          </Suspense>
        </section>
      ) : (
        <main id="main" ref={mainRef} tabIndex={-1} className={pathname === '/' || pathname === '/map'
          // The home page lays out its own full-width bands (each section uses .wk-wrap); a narrow page column would squeeze them.
          ? 'flex-1 outline-none'
          : pathname === '/explore' || pathname === '/events' || pathname.startsWith('/media') || pathname.startsWith('/organizations')
            // Discover and Events use the header's width so their grids and filters have room.
            ? 'outline-none mx-auto w-full max-w-[1440px] flex-1 px-4 py-8 sm:px-6 lg:px-8 lg:py-12 xl:px-12'
            : 'outline-none mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6'}>
          <Suspense fallback={<LoadingState />}>
            <Outlet />
          </Suspense>
        </main>
      )}
      {!workspace && <SiteFooter />}
    </div>
  )
}

