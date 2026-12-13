import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { listPublishedMedia } from '../lib/featuredVideo'
import { GALLERY, MODERATION_STEPS, extraMedia, mediaSlots, mediaState, type GalleryPhoto, type MediaSlot } from '../lib/mediaLibrary'
import { CAUSE_PHOTOS } from '../lib/causeImages'
import { isUuid } from '../lib/ids'
import { VideoPlayer } from '../components/VideoPlayer'
import { Icon } from '../components/Icon'
import { Button, EmptyState, LoadingState, PageHeader, buttonClass } from '../components/ui'
import { CompactMediaCard, Eyebrow, FeaturedMediaCard, MediaBadge, PublishedMediaCard } from '../components/media/MediaCards'

/** One cached read of published media_items, shared by every Stories & media page. */
function usePublishedMedia() {
  return useQuery({ queryKey: ['media', 'published'], queryFn: listPublishedMedia, staleTime: 60_000 })
}

const h2 = 'font-display text-[1.9rem] font-bold leading-[1.1] tracking-tight sm:text-4xl lg:text-[2.6rem]'

function CheckNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900">
      <span>We couldn’t check for newly published videos and stories. What you see below may be out of date.</span>
      <Button size="sm" variant="secondary" onClick={onRetry}>Try again</Button>
    </div>
  )
}

/** Orientation band (volunteer on mint, organization on forest): copy + outline beside an illustrative card. */
function OrientationBand({ slot, tone, reverse }: { slot: MediaSlot; tone: 'mint' | 'forest'; reverse?: boolean }) {
  const state = mediaState(slot.url)
  const dark = tone === 'forest'
  return (
    <section id={slot.category} aria-labelledby={`${slot.id}-h`}
      className={`-mx-4 scroll-mt-20 px-4 py-12 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 lg:py-16 xl:mx-0 xl:rounded-3xl xl:px-12 ${dark ? 'bg-forest-900 text-white' : 'bg-mint-100/70'}`}>
      <div className={`grid items-center gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14 ${reverse ? 'lg:[&>*:first-child]:order-2' : ''}`}>
        <div>
          <Eyebrow tone={dark ? 'light' : 'brand'}>{slot.kicker}</Eyebrow>
          <h2 id={`${slot.id}-h`} className={`mt-2 ${h2} ${dark ? 'text-white' : 'text-forest-900'}`}>{slot.title}</h2>
          <p className={`mt-3 max-w-xl text-[16px] leading-relaxed ${dark ? 'text-white/80' : 'text-ink-700'}`}>{slot.description}</p>
          <ul className="mt-5 flex flex-col gap-2.5">
            {slot.outline.map((o) => (
              <li key={o} className={`flex items-start gap-3 text-[15px] font-medium ${dark ? 'text-white' : 'text-ink-900'}`}>
                <Icon name="check" size={16} className={`mt-1 shrink-0 ${dark ? 'text-sage-200' : 'text-brand-700'}`} />{o}
              </li>
            ))}
          </ul>
          <Link to={`/media/${slot.id}`} className={`mt-6 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold underline-offset-4 hover:underline ${dark ? 'text-white' : 'text-brand-700'}`}>
            {state === 'published' ? 'Watch the video' : 'Video not published yet · see details'}<Icon name="chevron-right" size={16} />
          </Link>
        </div>
        <Link to={`/media/${slot.id}`} aria-hidden tabIndex={-1} className="group relative block overflow-hidden rounded-2xl">
          <img src={slot.photo.src} alt="" loading="lazy" className="aspect-video w-full object-cover transition-transform duration-500 group-hover:scale-[1.02]" />
          <span className="absolute left-3 top-3 flex gap-1.5"><MediaBadge kind={state} /><MediaBadge kind="illustrative" /></span>
          {state === 'published' && <span className="absolute left-1/2 top-1/2 grid h-16 w-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-forest-900 shadow-lg"><Icon name="play" size={24} /></span>}
        </Link>
      </div>
    </section>
  )
}

function GalleryTile({ p, onOpen, className = '' }: { p: GalleryPhoto; onOpen?: () => void; className?: string }) {
  const body = (
    <>
      <img src={p.src} alt={p.alt} loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
      <span className="absolute left-2.5 top-2.5 rounded-full bg-white/95 px-2.5 py-1 text-xs font-semibold text-ink-900">{p.label}</span>
      <span className="absolute inset-0 flex items-end bg-gradient-to-t from-ink-900/70 via-transparent p-3 text-sm font-semibold text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">Illustrative image · Open</span>
    </>
  )
  const cls = `group relative block overflow-hidden rounded-xl bg-mint-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest-900 ${className}`
  return onOpen
    ? <button type="button" onClick={onOpen} aria-label={`Open image: ${p.label}. ${p.alt}`} className={`${cls} w-full`}>{body}</button>
    : <Link to="/media/gallery" aria-label={`${p.label}: open the gallery`} className={cls}>{body}</Link>
}

function AvailabilityPanel() {
  return (
    <section id="availability" aria-labelledby="avail-h" className="scroll-mt-20 grid gap-8 rounded-2xl border border-neutral-100 bg-white p-6 sm:p-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12">
      <div>
        <Eyebrow>Media availability</Eyebrow>
        <h2 id="avail-h" className="mt-2 font-display text-2xl font-bold text-forest-900 sm:text-3xl">Organization photos, videos and stories</h2>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-700">Not available yet. Uploads need moderation, consent records and private storage checks. Nothing is shown until then, and no sample media is presented as real.</p>
      </div>
      <ol className="grid gap-5 sm:grid-cols-2">
        {MODERATION_STEPS.map(([t, d], i) => (
          <li key={t} className="flex gap-3">
            <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-mint-100 text-sm font-bold text-forest-900">{i + 1}</span>
            <span><span className="block font-semibold text-ink-900">{t}</span><span className="text-sm text-ink-500">{d}</span></span>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** /media — Stories & media home. */
export function MediaPage() {
  const q = usePublishedMedia()
  const [platform, volunteer, organization] = mediaSlots(q.data ?? [])
  const extra = extraMedia(q.data ?? [])
  const chips: [string, string][] = [['#featured', 'About the platform'], ['#volunteer', 'For volunteers'], ['#organization', 'For organizations'], ['#gallery', 'Gallery']]

  return (
    <div className="flex min-w-0 flex-col gap-14 lg:gap-20">
      <section aria-labelledby="media-h" className="grid items-center gap-8 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-12">
        <div className="min-w-0">
          <Eyebrow>Stories &amp; media</Eyebrow>
          <h1 id="media-h" className="mt-3 font-display text-[2.2rem] font-bold leading-[1.06] tracking-tight text-forest-900 sm:text-5xl lg:text-[3.5rem]">
            Stories that inspire. Communities that create change.
          </h1>
          <p className="mt-4 max-w-xl text-[16px] leading-relaxed text-ink-700 sm:text-lg">The people, experiences and community initiatives behind Worldkin Roster, from orientation guides to stories from the field.</p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <a href="#featured" className={buttonClass({ size: 'lg' })}>Explore stories</a>
            <a href="#availability" className={buttonClass({ variant: 'secondary', size: 'lg' })}>How media is reviewed</a>
          </div>
          <nav aria-label="Sections" className="-mx-4 mt-5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <ul className="flex w-max gap-2 sm:w-auto sm:flex-wrap">
              {chips.map(([href, label]) => (
                <li key={href}><a href={href} className="inline-flex min-h-10 items-center whitespace-nowrap rounded-full border border-line bg-white px-4 text-sm font-medium text-ink-700 hover:border-brand-600 hover:text-brand-800">{label}</a></li>
              ))}
            </ul>
          </nav>
        </div>
        <figure className="grid grid-cols-2 gap-3">
          <div className="relative col-span-2 overflow-hidden rounded-2xl">
            <img src={CAUSE_PHOTOS.food_security.src} alt={CAUSE_PHOTOS.food_security.alt} className="aspect-[16/10] w-full object-cover" />
            <MediaBadge kind="illustrative" className="absolute left-3 top-3" />
          </div>
          <img src={CAUSE_PHOTOS.environment.src} alt={CAUSE_PHOTOS.environment.alt} loading="lazy" className="hidden aspect-[3/2] w-full rounded-2xl object-cover sm:block" />
          <img src={CAUSE_PHOTOS.health.src} alt={CAUSE_PHOTOS.health.alt} loading="lazy" className="hidden aspect-[3/2] w-full rounded-2xl object-cover sm:block" />
          <figcaption className="sr-only">Illustrative photographs; not records of specific Worldkin Roster activities.</figcaption>
        </figure>
      </section>

      {q.isError && <CheckNotice onRetry={() => q.refetch()} />}

      <section id="featured" aria-labelledby="featured-h" className="scroll-mt-20">
        <Eyebrow>Featured story</Eyebrow>
        <h2 id="featured-h" className="sr-only">Featured story</h2>
        <div className="mt-4">{q.isPending ? <div className="aspect-video animate-pulse rounded-2xl bg-neutral-100 lg:aspect-[21/8]" aria-hidden /> : <FeaturedMediaCard slot={platform} />}</div>
      </section>

      <OrientationBand slot={volunteer} tone="mint" reverse />
      <OrientationBand slot={organization} tone="forest" />

      {extra.length > 0 && (
        <section aria-labelledby="published-h">
          <Eyebrow>Published</Eyebrow>
          <h2 id="published-h" className={`mt-2 ${h2} text-forest-900`}>Latest stories and videos</h2>
          <ul className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {extra.map((m) => <li key={m.id}><PublishedMediaCard m={m} /></li>)}
          </ul>
        </section>
      )}

      <section id="gallery" aria-labelledby="gallery-h" className="scroll-mt-20">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Eyebrow>Community gallery</Eyebrow>
            <h2 id="gallery-h" className={`mt-2 ${h2} text-forest-900`}>Moments from communities</h2>
            <p className="mt-2 max-w-2xl text-ink-700">Illustrative photography showing the kinds of activity organizations run. It does not document specific Worldkin Roster events.</p>
          </div>
          <Link to="/media/gallery" className={buttonClass({ variant: 'secondary', className: 'hidden sm:inline-flex' })}>Open full gallery<Icon name="chevron-right" size={16} /></Link>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4 lg:grid-rows-2">
          <GalleryTile p={GALLERY[0]} className="aspect-square lg:col-span-2 lg:row-span-2 lg:aspect-auto" />
          <GalleryTile p={GALLERY[1]} className="aspect-square lg:aspect-[4/3]" />
          <GalleryTile p={GALLERY[3]} className="aspect-square lg:row-span-2 lg:aspect-auto" />
          <GalleryTile p={GALLERY[4]} className="aspect-square lg:aspect-[4/3]" />
        </div>
        <Link to="/media/gallery" className={buttonClass({ variant: 'secondary', className: 'mt-4 w-full sm:hidden' })}>Open full gallery<Icon name="chevron-right" size={16} /></Link>
      </section>

      <AvailabilityPanel />

      <section aria-labelledby="share-h" className="grid gap-5 rounded-2xl bg-mint-100/70 p-6 sm:p-10 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
        <div>
          <h2 id="share-h" className="font-display text-2xl font-bold text-forest-900 sm:text-3xl">Have a story to share?</h2>
          <p className="mt-2 max-w-2xl text-ink-700">Approved organizations will be able to submit photos and videos for moderation once media uploads open.</p>
        </div>
        <Link to="/signup?as=organization" className={buttonClass({ size: 'lg' })}>Register your organization</Link>
      </section>
    </div>
  )
}

/** /media/:id — one orientation slot, or a published video from media_items. */
export function MediaDetailPage() {
  const { id = '' } = useParams()
  const q = usePublishedMedia()
  const slots = mediaSlots(q.data ?? [])
  const slot = slots.find((s) => s.id === id)
  const row = !slot && isUuid(id) ? q.data?.find((m) => m.id === id && m.kind === 'video') : undefined

  if (!slot && q.isPending && isUuid(id)) return <LoadingState label="Loading video" />
  if (!slot && !row) {
    return <><PageHeader title="Video not available" /><EmptyState title="This item can't be shown">It may not be published yet, or it was removed. <Link className="text-brand-700 underline" to="/media">Back to Stories &amp; media</Link></EmptyState></>
  }
  const title = slot?.title ?? row!.title
  const description = slot?.description ?? row!.description ?? ''
  const url = slot?.url ?? `https://www.youtube.com/watch?v=${row!.youtube_id}`
  const kicker = slot?.kicker ?? 'Video'
  const state = mediaState(url)
  const others = slots.filter((s) => s.id !== slot?.id)

  return (
    <div className="flex min-w-0 flex-col gap-12 lg:gap-16">
      <div>
        <nav aria-label="Breadcrumb" className="mb-4 text-sm">
          <Link to="/media" className="inline-flex min-h-9 items-center gap-1 font-medium text-brand-700 hover:underline sm:hidden"><Icon name="chevron-right" size={15} className="rotate-180" />Stories &amp; media</Link>
          <ol className="hidden flex-wrap items-center gap-1.5 text-ink-500 sm:flex">
            <li><Link className="hover:text-brand-700 hover:underline" to="/media">Stories &amp; media</Link></li>
            <li aria-hidden>/</li><li>{kicker}</li><li aria-hidden>/</li>
            <li aria-current="page" className="max-w-md truncate text-ink-700">{title}</li>
          </ol>
        </nav>

        {q.isError && <div className="mb-4"><CheckNotice onRetry={() => q.refetch()} /></div>}

        <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] lg:gap-12">
          <div id="player" className="min-w-0 scroll-mt-24">
            {state === 'published' ? (
              <VideoPlayer url={url} title={title} />
            ) : (
              <div className="relative overflow-hidden rounded-2xl bg-forest-900" role="img" aria-label={`${title}: video not published yet`}>
                {slot && <img src={slot.photo.src} alt="" className="aspect-video w-full object-cover opacity-90" />}
                <span className="absolute left-3 top-3 flex gap-1.5"><MediaBadge kind={state} /><MediaBadge kind="illustrative" /></span>
                <p className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-ink-900/80 px-4 py-3 text-sm font-medium text-white">
                  <Icon name="info" size={16} />{state === 'unavailable' ? 'This video link is not valid.' : 'Not published yet. No video to play.'}
                </p>
              </div>
            )}
          </div>

          <div className="min-w-0">
            <div className="flex flex-wrap gap-2">
              <span className="rounded-full bg-mint-100 px-3 py-1 text-xs font-semibold text-forest-900">{kicker}</span>
              <span className="rounded-full bg-neutral-100 px-3 py-1 text-xs font-semibold text-ink-700">Video</span>
            </div>
            <h1 className="mt-3 font-display text-3xl font-bold leading-tight text-forest-900 sm:text-4xl">{title}</h1>
            {description && <p className="mt-3 text-[16px] leading-relaxed text-ink-700">{description}</p>}
            <div className="mt-6 rounded-2xl border border-neutral-100 bg-white p-5">
              <Eyebrow>Publication status</Eyebrow>
              {state === 'published' ? (
                <>
                  <p className="mt-1 font-semibold text-ink-900">Published</p>
                  <p className="mt-1 text-sm text-ink-700">Captions are shown in the player when the video provides them. A written transcript has not been published yet.</p>
                  <a href="#player" className={buttonClass({ className: 'mt-4 w-full' })}><Icon name="play" size={16} />Watch story</a>
                </>
              ) : (
                <>
                  <p className="mt-1 font-semibold text-ink-900">{state === 'unavailable' ? 'Video unavailable' : 'Video not published yet'}</p>
                  <p className="mt-1 text-sm text-ink-700">The Worldkin team has not supplied this video link yet. When it is added, the player replaces this panel.</p>
                  <button type="button" disabled className={buttonClass({ variant: 'secondary', className: 'mt-4 w-full' })}>Watch story · not available</button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] lg:gap-12">
        {slot ? (
          <section aria-labelledby="covers-h">
            <h2 id="covers-h" className="font-display text-2xl font-bold text-forest-900">What this video covers</h2>
            <ol className="mt-4 divide-y divide-neutral-100 border-y border-neutral-100">
              {slot.outline.map((o, i) => (
                <li key={o} className="flex items-baseline gap-4 py-3.5 text-[16px] text-ink-900"><span className="w-6 shrink-0 text-sm font-semibold tabular-nums text-brand-700">{String(i + 1).padStart(2, '0')}</span>{o}</li>
              ))}
            </ol>
            <p className="mt-3 text-sm text-ink-500">Planned outline. Final chapters follow the video once it is published.</p>
          </section>
        ) : <div />}
        <section aria-labelledby="more-h">
          <h2 id="more-h" className="font-display text-2xl font-bold text-forest-900">Keep exploring</h2>
          <ul className="mt-4 flex flex-col gap-3">{others.map((s) => <li key={s.id}><CompactMediaCard slot={s} /></li>)}</ul>
        </section>
      </div>

      <section aria-labelledby="cta-h" className="grid gap-5 rounded-2xl bg-forest-900 p-6 text-white sm:p-10 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
        <div>
          <h2 id="cta-h" className="font-display text-2xl font-bold sm:text-3xl">Prefer to start with an opportunity?</h2>
          <p className="mt-2 text-white/80">Browse events and organizations on Worldkin Roster.</p>
        </div>
        <Link to="/events" className={buttonClass({ variant: 'inverse', size: 'lg' })}>Browse events</Link>
      </section>
    </div>
  )
}

/** /media/gallery — illustrative gallery with cause filter and an accessible full view. */
export function GalleryPage() {
  const [cause, setCause] = useState<string>('')
  const [open, setOpen] = useState<number | null>(null)
  const list = cause ? GALLERY.filter((p) => p.cause === cause) : GALLERY
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open !== null && !d.open) d.showModal()
    if (open === null && d.open) d.close()
  }, [open])
  const step = (n: number) => setOpen((i) => (i === null ? i : (i + n + list.length) % list.length))
  const cur = open !== null ? list[open] : null

  return (
    <div className="flex min-w-0 flex-col gap-8">
      <nav aria-label="Breadcrumb" className="text-sm"><Link to="/media" className="inline-flex min-h-9 items-center gap-1 font-medium text-brand-700 hover:underline"><Icon name="chevron-right" size={15} className="rotate-180" />Stories &amp; media</Link></nav>
      <header>
        <Eyebrow>Community gallery</Eyebrow>
        <h1 className="mt-2 font-display text-[2.2rem] font-bold leading-[1.08] tracking-tight text-forest-900 sm:text-5xl">Moments from communities</h1>
        <p className="mt-3 max-w-2xl text-ink-700">Illustrative photography showing the kinds of activity organizations run. It does not document specific Worldkin Roster events.</p>
      </header>
      <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <div role="group" aria-label="Filter by cause" className="flex w-max gap-2 sm:w-auto sm:flex-wrap">
          {[{ cause: '', label: 'All' }, ...GALLERY].map((p) => (
            <button key={p.cause || 'all'} type="button" aria-pressed={cause === p.cause} onClick={() => setCause(p.cause)}
              className={`inline-flex min-h-10 items-center whitespace-nowrap rounded-full border px-4 text-sm font-medium ${cause === p.cause ? 'border-forest-900 bg-forest-900 text-white' : 'border-line bg-white text-ink-700 hover:border-brand-600'}`}>{p.label}</button>
          ))}
        </div>
      </div>
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:gap-4">
        {list.map((p, i) => <li key={p.cause}><GalleryTile p={p} onOpen={() => setOpen(i)} className="aspect-square md:aspect-[4/3]" /></li>)}
      </ul>
      <p className="text-sm text-ink-500">Illustrative images · not photographs of specific events.</p>

      <section aria-labelledby="real-h" className="flex flex-col gap-3 rounded-2xl border border-neutral-100 bg-white p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <div>
          <Eyebrow>Real media</Eyebrow>
          <h2 id="real-h" className="mt-1 font-display text-2xl font-bold text-forest-900">Organization photos will appear here</h2>
          <p className="mt-2 max-w-2xl text-sm text-ink-700">Once organizations can upload media, each item passes a consent check and moderation before it replaces an illustrative image.</p>
        </div>
        <Link to="/media#availability" className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 hover:underline">How media is reviewed</Link>
      </section>

      <dialog ref={ref} aria-label={cur ? `${cur.label}: ${cur.alt}` : 'Image'} onClose={() => setOpen(null)}
        onKeyDown={(e) => { if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowLeft') step(-1) }}
        onClick={(e) => { if (e.target === e.currentTarget) setOpen(null) }}
        className="m-auto w-[min(100%-2rem,64rem)] max-w-none overflow-hidden rounded-2xl bg-ink-900 p-0 text-white backdrop:bg-ink-900/80 [&:not([open])]:hidden">
        {cur && (
          <div className="grid md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div className="relative bg-black">
              <img src={cur.src} alt={cur.alt} className="aspect-[3/2] w-full object-contain" />
              <MediaBadge kind="illustrative" className="absolute left-3 top-3" />
            </div>
            <div className="flex flex-col gap-3 p-5 sm:p-6">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-sage-200">{cur.label}</p>
              <p className="text-lg font-semibold">{cur.alt}</p>
              <p className="text-sm text-white/70">Illustrative photograph. Not a record of a specific event.</p>
              <p className="text-sm text-white/60" aria-live="polite">{(open ?? 0) + 1} of {list.length}</p>
              <div className="mt-auto flex items-center gap-2 pt-2">
                <button type="button" onClick={() => step(-1)} aria-label="Previous image" className="grid h-11 w-11 place-items-center rounded-full border border-white/30 hover:bg-white/10"><Icon name="chevron-right" size={18} className="rotate-180" /></button>
                <button type="button" onClick={() => step(1)} aria-label="Next image" className="grid h-11 w-11 place-items-center rounded-full border border-white/30 hover:bg-white/10"><Icon name="chevron-right" size={18} /></button>
                <button type="button" onClick={() => setOpen(null)} className="ml-auto inline-flex min-h-11 items-center rounded-full bg-white px-5 text-sm font-semibold text-ink-900">Close</button>
              </div>
            </div>
          </div>
        )}
      </dialog>
    </div>
  )
}
