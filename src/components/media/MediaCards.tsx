import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { MediaSlot, MediaState } from '../../lib/mediaLibrary'
import { mediaState } from '../../lib/mediaLibrary'
import type { PublishedMedia } from '../../lib/featuredVideo'
import { Icon } from '../Icon'

/**
 * Media card system: one anatomy (image, state badge, category, title, description, action). The state decides
 * whether anything can be played — a play mark exists only for a real, published video link.
 */
export type BadgeKind = MediaState | 'review' | 'illustrative'
const BADGE: Record<BadgeKind, { label: string; cls: string }> = {
  soon: { label: 'Video coming soon', cls: 'bg-white/95 text-ink-900 ring-1 ring-black/5' },
  published: { label: 'Published', cls: 'bg-forest-900 text-white' },
  review: { label: 'In review', cls: 'bg-mint-100 text-forest-900' },
  illustrative: { label: 'Illustrative image', cls: 'bg-ink-900/85 text-white' },
  unavailable: { label: 'Unavailable', cls: 'bg-rose-50 text-rose-800 ring-1 ring-rose-200' },
}
export function MediaBadge({ kind, className = '' }: { kind: BadgeKind; className?: string }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${BADGE[kind].cls} ${className}`}>{BADGE[kind].label}</span>
}

export const Eyebrow = ({ children, tone = 'brand' }: { children: ReactNode; tone?: 'brand' | 'light' }) => (
  <p className={`text-[11px] font-semibold uppercase tracking-[0.12em] ${tone === 'light' ? 'text-sage-200' : 'text-brand-700'}`}>{children}</p>
)

const STATE_LINE: Record<MediaState, string> = { published: 'Watch video', soon: 'Video not published yet', unavailable: 'Video unavailable' }
const shell = 'group relative overflow-hidden rounded-2xl border border-neutral-100 bg-white shadow-[0_1px_2px_rgba(20,26,34,0.04)] transition-[border-color,box-shadow] hover:border-brand-600/40 hover:shadow-[0_8px_24px_rgba(20,26,34,0.08)]'
const cover = (to: string, title: string) => (
  <Link to={to} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none group-focus-within:underline">{title}</Link>
)

/** Image area: illustrative photo with its state badge; a play mark only when published. */
export function MediaImage({ src, alt, state, ratio = 'aspect-[3/2]', illustrative = true, play = state === 'published' }: { src: string; alt: string; state: MediaState; ratio?: string; illustrative?: boolean; play?: boolean }) {
  return (
    <div className={`relative ${ratio} overflow-hidden bg-mint-100`}>
      <img src={src} alt={alt} loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.02]" />
      <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
        <MediaBadge kind={state} />
        {illustrative && state !== 'published' && <MediaBadge kind="illustrative" className="hidden sm:inline-flex" />}
      </div>
      {play && (
        <span aria-hidden className="absolute left-1/2 top-1/2 grid h-14 w-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-forest-900 shadow-lg transition-transform group-hover:scale-105">
          <Icon name="play" size={22} />
        </span>
      )}
    </div>
  )
}

/** A · Featured: the platform video, 7/5 split on desktop, stacked on mobile. */
export function FeaturedMediaCard({ slot }: { slot: MediaSlot }) {
  const state = mediaState(slot.url)
  return (
    <article className={`${shell} grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]`}>
      <MediaImage src={slot.photo.src} alt={slot.photo.alt} state={state} ratio="aspect-video lg:aspect-auto lg:h-full lg:min-h-[22rem]" />
      <div className="flex flex-col p-5 sm:p-8">
        <span className="self-start rounded-full bg-mint-100 px-3 py-1 text-xs font-semibold text-forest-900">{slot.kicker}</span>
        <h3 className="mt-4 font-display text-[1.6rem] font-bold leading-tight text-forest-900 sm:text-3xl">{cover(`/media/${slot.id}`, slot.title)}</h3>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-700 sm:text-base">{slot.description}</p>
        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 lg:mt-auto">
          <span aria-hidden className={`inline-flex min-h-11 items-center gap-2 rounded-lg px-5 text-[15px] font-semibold ${state === 'published' ? 'bg-brand-700 text-white group-hover:bg-brand-800' : 'bg-neutral-100 text-ink-500'}`}>
            {state === 'published' ? <><Icon name="play" size={16} />Watch story</> : 'Watch story'}
          </span>
          {state !== 'published' && <span className="text-sm text-ink-500">Available once the video is published</span>}
        </div>
      </div>
    </article>
  )
}

/** C · Standard card (and D when published). */
export function MediaCard({ slot }: { slot: MediaSlot }) {
  const state = mediaState(slot.url)
  return (
    <article className={`${shell} flex h-full flex-col`}>
      <MediaImage src={slot.photo.src} alt={slot.photo.alt} state={state} />
      <div className="flex flex-1 flex-col p-5">
        <Eyebrow>{slot.kicker}</Eyebrow>
        <h3 className="mt-1.5 font-display text-xl font-bold leading-snug text-forest-900">{cover(`/media/${slot.id}`, slot.title)}</h3>
        <p className="mt-2 line-clamp-2 text-sm text-ink-700">{slot.description}</p>
        <p className={`mt-auto pt-4 text-sm font-semibold ${state === 'published' ? 'text-brand-700' : 'text-ink-500'}`}>{STATE_LINE[state]}</p>
      </div>
    </article>
  )
}

/** B · Compact horizontal: "Keep exploring" lists. */
export function CompactMediaCard({ slot }: { slot: MediaSlot }) {
  const state = mediaState(slot.url)
  return (
    <article className={`${shell} flex`}>
      <img src={slot.photo.src} alt="" loading="lazy" className="w-28 shrink-0 object-cover sm:w-32" />
      <div className="flex min-w-0 flex-1 flex-col p-4">
        <Eyebrow>{slot.kicker}</Eyebrow>
        <h3 className="mt-1 text-[15px] font-bold leading-snug text-ink-900">{cover(`/media/${slot.id}`, slot.title)}</h3>
        <p className="mt-auto pt-2 text-xs font-medium text-ink-500">{state === 'published' ? 'Published · Watch video' : 'Video coming soon'}</p>
      </div>
    </article>
  )
}

/** Published item from media_items: a video (to its page) or a story (to its link). Real, so no "Illustrative" label. */
export function PublishedMediaCard({ m }: { m: PublishedMedia }) {
  const img = m.thumbnail_url ?? (m.youtube_id ? `https://i.ytimg.com/vi/${m.youtube_id}/hqdefault.jpg` : '')
  const isVideo = m.kind === 'video'
  const href = isVideo ? `/media/${m.id}` : m.link_url
  const title = !href ? m.title : href.startsWith('/')
    ? cover(href, m.title)
    : <a href={href} target="_blank" rel="noopener noreferrer" className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none group-focus-within:underline">{m.title}<span className="sr-only"> (opens in a new tab)</span></a>
  return (
    <article className={`${shell} flex h-full flex-col`}>
      <MediaImage src={img} alt="" state="published" play={isVideo} illustrative={false} />
      <div className="flex flex-1 flex-col p-5">
        <Eyebrow>{isVideo ? 'Video' : 'Story'}</Eyebrow>
        <h3 className="mt-1.5 font-display text-xl font-bold leading-snug text-forest-900">{title}</h3>
        {m.description && <p className="mt-2 line-clamp-3 text-sm text-ink-700">{m.description}</p>}
        {href && <p className="mt-auto inline-flex items-center gap-1 pt-4 text-sm font-semibold text-brand-700">{isVideo ? 'Watch video' : 'Read story'}<Icon name={href.startsWith('/') ? 'chevron-right' : 'external-link'} size={14} /></p>}
      </div>
    </article>
  )
}

