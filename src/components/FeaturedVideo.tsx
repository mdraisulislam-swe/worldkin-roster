import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { getFeaturedVideo, isSafeLink, youtubeUrl } from '../lib/featuredVideo'
import { VideoPlayer } from './VideoPlayer'

const CTA = 'mt-7 inline-flex min-h-11 items-center rounded-lg bg-brand-700 px-5 text-[15px] font-semibold text-white hover:bg-brand-800'

/** Home page: our mission, as a video and words. Until an administrator publishes a video (Admin → Video), a clearly
 *  labelled placeholder introduces Worldkin instead: no invented URL, no embed, nothing that pretends to play. */
export function FeaturedVideo() {
  const { data: v, isPending } = useQuery({ queryKey: ['featured-video'], queryFn: getFeaturedVideo, staleTime: 60_000 })
  if (isPending) return null
  if (!v) return <VideoPlaceholder />
  return (
    <section aria-labelledby="mission-h" className="wk-wrap pt-16 sm:pt-24">
      <div className="grid items-center gap-8 border-t border-line pt-12 sm:pt-16 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-14">
        <VideoPlayer key={v.youtube_id} url={youtubeUrl(v.youtube_id)} title={v.title} />
        <div className="min-w-0">
          <p className="wk-eyebrow text-brand-700">Our mission</p>
          <h2 id="mission-h" className="mt-3 break-words text-title font-bold tracking-tight text-forest-900">{v.title}</h2>
          {v.description && <p className="mt-4 max-w-prose whitespace-pre-line break-words text-[17px] leading-relaxed text-ink-700">{v.description}</p>}
          {v.link_url && isSafeLink(v.link_url) && (v.link_url.startsWith('/')
            ? <Link to={v.link_url} className={CTA}>Learn more</Link>
            : <a href={v.link_url} target="_blank" rel="noopener noreferrer" className={CTA}>Learn more<span className="sr-only"> (opens in a new tab)</span></a>)}
        </div>
      </div>
    </section>
  )
}

const POINTS = ['Organizations are approved before they publish', 'Seats are never overbooked', 'Hours are confirmed by organization staff']

function VideoPlaceholder() {
  return (
    <section aria-labelledby="intro-h" className="bg-forest-900 text-white">
      <div className="wk-wrap grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-14">
        <div role="img" aria-label="Video placeholder: the introduction video has not been published yet"
          className="relative grid aspect-video w-full place-items-center overflow-hidden rounded-2xl border border-white/15 bg-[radial-gradient(120%_90%_at_30%_20%,rgb(47_143_106/0.35),transparent_60%),linear-gradient(160deg,#124a43,#0a302c)]">
          <span className="flex flex-col items-center gap-3 text-center">
            <span aria-hidden className="grid h-16 w-16 place-items-center rounded-full bg-white/95 text-forest-900 shadow-lift sm:h-20 sm:w-20">
              <svg viewBox="0 0 24 24" width={30} height={30} fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" /></svg>
            </span>
            <span className="rounded-full bg-black/25 px-3 py-1 text-[13px] font-medium text-sage-200">Introduction video coming soon</span>
          </span>
        </div>
        <div className="min-w-0">
          <h2 id="intro-h" className="text-title font-bold tracking-tight">Introducing Worldkin</h2>
          <p className="mt-4 max-w-prose text-[17px] leading-relaxed text-sage-200">One place where volunteers find meaningful work with approved organizations, take part fairly, and keep a record of experience the organization itself confirms.</p>
          <ul className="mt-5 grid gap-2.5 text-[15.5px] text-white">
            {POINTS.map((p) => (
              <li key={p} className="flex items-start gap-2.5"><svg aria-hidden viewBox="0 0 24 24" width={18} height={18} className="mt-0.5 shrink-0 text-natural-500" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>{p}</li>
            ))}
          </ul>
          <Link to="/explore" className="mt-7 inline-flex min-h-11 items-center rounded-lg bg-white px-5 text-[15px] font-semibold text-forest-900 transition-colors hover:bg-mint-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Browse opportunities</Link>
        </div>
      </div>
    </section>
  )
}
