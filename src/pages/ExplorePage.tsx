import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useSearchParams } from 'react-router'
import { useAuth } from '../auth/AuthProvider'
import { Constants } from '../lib/database.types'
import { CAUSE_LABELS } from '../lib/format'
import { COUNTRY_OPTIONS } from '../lib/geo'
import { searchOpportunities } from '../lib/platform'
import { pickCardPhotos } from '../lib/causeImages'
import { APPROVED_SHORT } from '../lib/orgTrust'
import { useNow } from '../lib/useNow'
import { toAppError } from '../lib/errors'
import { SORTS, activeChips, countActive, fieldCls, readFilters, readPage, readSort, toSearch, writeFilters, type DiscoverFilters } from '../lib/discover'
import { DiscoverCard, DiscoverCardSkeletons } from '../components/explore/DiscoverCard'
import { FilterSheet, FilterSidebar } from '../components/explore/DiscoverFilters'
import { CategoryIcon } from '../components/CategoryIcon'
import { Button, EmptyState, ErrorState, buttonClass } from '../components/ui'
import { Icon } from '../components/Icon'

const PAGE_SIZE = 12
const countryName = (code: string) => COUNTRY_OPTIONS.find((c) => c.value === code)?.label ?? code

/**
 * Discover (/explore): search, cause browsing, filters, sort and pagination over `search_opportunities`
 * (published listings of approved organizations only, enforced in the database). All state lives in the URL.
 */
export function ExplorePage() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const { session } = useAuth()
  const now = useNow()
  const applied = useMemo(() => readFilters(params), [params])
  const sort = readSort(params, !!applied.q)
  const page = readPage(params)
  const search = toSearch(applied, sort, page, PAGE_SIZE)
  const q = useQuery({ queryKey: ['search', search], queryFn: () => searchOpportunities(search), placeholderData: (prev) => prev })

  // Draft filters for the sidebar / sheet; re-synced whenever the URL changes (apply, chip removal, back/forward).
  const [draft, setDraft] = useState<DiscoverFilters>(applied)
  const [synced, setSynced] = useState(params.toString())
  if (synced !== params.toString()) { setSynced(params.toString()); setDraft(applied) }
  const [sheetOpen, setSheetOpen] = useState(false)

  const explicitSort = params.get('sort')
  const apply = (f: DiscoverFilters) => setParams(writeFilters(f, f.q ? explicitSort : explicitSort === 'relevance' ? null : explicitSort))
  const setOne = <K extends keyof DiscoverFilters>(k: K, v: DiscoverFilters[K]) => apply({ ...applied, [k]: v })
  const goToPage = (n: number) => {
    const next = new URLSearchParams(params)
    if (n > 1) next.set('page', String(n)); else next.delete('page')
    setParams(next)
    document.getElementById('results-h')?.scrollIntoView({ block: 'start' })
  }

  const active = countActive(applied)
  const chips = activeChips(applied, countryName)
  const dirty = JSON.stringify(draft) !== JSON.stringify(applied)
  const rows = useMemo(() => q.data?.rows ?? [], [q.data])
  const photos = useMemo(() => pickCardPhotos(rows), [rows])
  const total = q.data?.total ?? 0
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const mapHref = applied.country ? `/map?kind=opp&country=${applied.country}` : '/map?kind=opp'
  const back = { from: `${location.pathname}${location.search}` }

  return (
    <div className="flex flex-col gap-8 sm:gap-10 lg:gap-12">
      {/* Hero + search */}
      <section aria-labelledby="discover-h" className="flex flex-col gap-6">
        <div className="max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-[0.1em] text-brand-700">Discover</p>
          <h1 id="discover-h" className="mt-2 font-display text-[2.1rem] font-extrabold leading-[1.08] tracking-tight text-forest-900 sm:text-5xl">Find opportunities that matter.</h1>
          <p className="mt-3 text-[16px] leading-relaxed text-ink-700 sm:text-lg">Voluntary, stipend-based and paid roles from approved organizations.</p>
          <p className="mt-1 text-sm text-ink-500">{APPROVED_SHORT}</p>
        </div>
        <form role="search" key={`s-${applied.q}-${applied.city}`} onSubmit={(e) => {
          e.preventDefault()
          const f = new FormData(e.currentTarget)
          apply({ ...applied, q: String(f.get('q') ?? '').trim(), city: String(f.get('city') ?? '').trim() })
        }} className="grid gap-3 rounded-2xl border border-neutral-100 bg-white p-3 shadow-[0_1px_2px_rgba(20,26,34,0.04)] sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] sm:p-4">
          <label className="relative block">
            <span className="sr-only">Search opportunities</span>
            <Icon name="search" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
            <input name="q" type="search" defaultValue={applied.q} placeholder="Search title or keyword" className={`${fieldCls} pl-10`} />
          </label>
          <label className="relative block">
            <span className="sr-only">City</span>
            <Icon name="map-pin" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-500" />
            <input name="city" defaultValue={applied.city} placeholder="City" autoComplete="address-level2" className={`${fieldCls} pl-10`} />
          </label>
          <Button type="submit" className="w-full sm:w-auto sm:px-7">Search</Button>
        </form>
      </section>

      {/* Category discovery: every cause the platform stores. Scrolls sideways on small screens. */}
      <nav aria-labelledby="causes-h">
        <h2 id="causes-h" className="mb-3 text-xs font-semibold uppercase tracking-[0.08em] text-ink-500">Browse by cause</h2>
        <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 [scrollbar-width:none]">
          {(['', ...Constants.public.Enums.cause_category] as const).map((c) => {
            const on = applied.cause === c
            return (
              <li key={c || 'all'} className="shrink-0">
                <button type="button" aria-pressed={on} onClick={() => setOne('cause', c)}
                  className={`inline-flex min-h-10 items-center gap-2 rounded-full border py-1 pl-1.5 pr-3.5 text-sm font-medium transition-colors ${on ? 'border-brand-700 bg-brand-700 text-white' : 'border-line bg-white text-ink-700 hover:border-brand-600'} ${c ? '' : 'pl-3.5'}`}>
                  {c && <CategoryIcon cause={c} size={28} shape="rounded-full" />}
                  {c ? CAUSE_LABELS[c] : 'All causes'}
                </button>
              </li>
            )
          })}
        </ul>
      </nav>

      <div className="grid gap-8 lg:grid-cols-[248px_minmax(0,1fr)] xl:gap-10">
        <aside className="hidden lg:block">
          <div className="sticky top-24"><FilterSidebar draft={draft} onChange={setDraft} onApply={apply} dirty={dirty} active={active} /></div>
        </aside>

        <section aria-labelledby="results-h" className="min-w-0 scroll-mt-24">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="mr-auto min-w-0 basis-full sm:basis-auto">
              <h2 id="results-h" className="text-lg font-bold text-ink-900" aria-live="polite">
                {q.data ? `${total} ${total === 1 ? 'opportunity' : 'opportunities'}` : 'Opportunities'}
              </h2>
              {applied.q && <p className="truncate text-sm text-ink-500">for “{applied.q}”</p>}
            </div>
            <button type="button" onClick={() => setSheetOpen(true)} className={buttonClass({ variant: 'secondary', className: 'lg:hidden' })} aria-haspopup="dialog">
              <Icon name="sliders" size={18} />Filters{active > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-brand-700 px-1.5 text-xs text-white">{active}</span>}
            </button>
            <label className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none">
              <span className="hidden whitespace-nowrap text-sm text-ink-500 sm:inline">Sort by</span>
              <span className="sr-only sm:hidden">Sort by</span>
              <select value={sort} className={`${fieldCls} min-w-0 sm:w-auto sm:pr-8`} onChange={(e) => { const n = new URLSearchParams(params); n.set('sort', e.target.value); n.delete('page'); setParams(n) }}>
                {SORTS.filter((s) => s.value !== 'relevance' || applied.q).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>
            <Link to={mapHref} className={buttonClass({ variant: 'secondary' })}><Icon name="map" size={18} /><span className="hidden sm:inline">Map view</span><span className="sr-only sm:hidden">Map view</span></Link>
          </div>

          {chips.length > 0 && (
            <ul aria-label="Active filters" className="mb-5 flex flex-wrap items-center gap-2">
              {chips.map((c) => (
                <li key={c.key}>
                  <button type="button" onClick={() => setOne(c.key, (c.key === 'open' ? false : '') as never)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-sage-100 px-3 text-sm font-medium text-forest-900 hover:bg-sage-200" aria-label={`Remove filter: ${c.label}`}>
                    {c.label}<Icon name="x" size={14} />
                  </button>
                </li>
              ))}
              <li><button type="button" className="min-h-9 px-2 text-sm font-medium text-brand-700 underline-offset-2 hover:underline" onClick={() => apply({ ...readFilters(new URLSearchParams()), q: applied.q })}>Clear all</button></li>
            </ul>
          )}

          {q.isPending && <DiscoverCardSkeletons count={6} />}
          {q.isError && <ErrorState message={toAppError(q.error).message} onRetry={() => q.refetch()} />}
          {q.data && rows.length === 0 && (
            <EmptyState title="No opportunities match">
              {active > 0 || applied.q ? 'Try removing a filter, a different keyword or a wider date range.' : 'No approved organization has a published opportunity right now. Please check back soon.'}
            </EmptyState>
          )}
          {rows.length > 0 && (
            <>
              <ul className={`grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3 xl:gap-6 ${q.isPlaceholderData ? 'opacity-60' : ''}`}>
                {rows.map((o) => <li key={o.id}><DiscoverCard o={o} now={now} photo={photos.get(o.id)} linkState={back} /></li>)}
              </ul>
              {totalPages > 1 && (
                <nav aria-label="Pagination" className="mt-8 flex flex-wrap items-center justify-center gap-2">
                  <Button variant="secondary" disabled={page <= 1} onClick={() => goToPage(page - 1)}>Previous</Button>
                  <span className="px-3 text-sm text-ink-700">Page {page} of {totalPages}</span>
                  <Button variant="secondary" disabled={page >= totalPages} onClick={() => goToPage(page + 1)}>Next</Button>
                </nav>
              )}
            </>
          )}
        </section>
      </div>

      {/* Discovery CTA: real next steps only. */}
      <section aria-labelledby="cta-h" className="grid gap-5 rounded-2xl bg-forest-900 p-6 text-white sm:p-8 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
        <div>
          <h2 id="cta-h" className="text-xl font-bold sm:text-2xl">{session ? 'Get better matches' : 'Ready to lend a hand?'}</h2>
          <p className="mt-2 max-w-2xl text-white/80">
            {session
              ? 'Keep your skills and availability up to date so you can see which listings match your profile.'
              : 'Create a free profile to join shifts and apply to opportunities. Your confirmed hours build your record.'}
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          {session
            ? <Link to="/me/profile" className={buttonClass({ variant: 'inverse', size: 'lg' })}>Update my profile</Link>
            : <Link to="/signup" className={buttonClass({ variant: 'inverse', size: 'lg' })}>Create a free profile</Link>}
          <Link to="/events" className={buttonClass({ variant: 'inverse-outline', size: 'lg' })}>See upcoming events</Link>
        </div>
      </section>

      <FilterSheet open={sheetOpen} onClose={() => { setSheetOpen(false); setDraft(readFilters(params)) }} draft={draft} onChange={setDraft} onApply={apply} active={active} />
    </div>
  )
}
