import { useQuery } from '@tanstack/react-query'
import { useState, type CSSProperties } from 'react'
import { PARTNERS_V2_LIVE, getPublicPartners, type Partner } from '../lib/partners'

/** Fewer logos than this stay still: they cannot fill the row. */
const MIN_MOVING = 5

/** Home page: confirmed partners only. Current partners and collaborators move; past partners are listed apart. */
export function PartnerMarquee() {
  const { data } = useQuery({ queryKey: ['partners'], queryFn: getPublicPartners, staleTime: 300_000, enabled: PARTNERS_V2_LIVE })
  const [paused, setPaused] = useState(false)
  const [tabbed, setTabbed] = useState(false)
  if (!data?.length) return null
  const now = data.filter((p) => p.relationship !== 'past'), past = data.filter((p) => p.relationship === 'past')
  const moving = now.length >= MIN_MOVING

  return (
    <section aria-labelledby="partners-h" className="border-b border-line bg-white py-12 sm:py-16">
      <div className="wk-wrap">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 id="partners-h" className="text-title font-bold tracking-tight text-forest-900">{now.length ? 'Our partners & collaborators' : 'Past partners'}</h2>
          </div>
          {moving && (
            <button type="button" onClick={() => setPaused((v) => !v)} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50 motion-reduce:hidden">
              {paused ? 'Play' : 'Pause'}<span className="sr-only"> moving logos</span>
            </button>
          )}
        </div>
      </div>
      {now.length > 0 && (moving ? (
        <div className="wk-marquee mt-8" data-paused={paused || undefined} data-tabbed={tabbed || undefined} style={{ '--wk-marquee-time': `${Math.max(40, now.length * 7)}s` } as CSSProperties}
          onFocus={(e) => { const el = e.target; if (!el.matches(':focus-visible')) return; setTabbed(true); requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest', inline: 'center' })) }}
          onBlur={(e) => { if (e.currentTarget.contains(e.relatedTarget)) return; setTabbed(false); e.currentTarget.scrollLeft = 0 }}>
          <div className="wk-marquee-track">
            <ul>{now.map((p) => <Logo key={p.id} p={p} />)}</ul>
            <ul aria-hidden className="motion-reduce:hidden">{now.map((p) => <Logo key={p.id} p={p} copy />)}</ul>
          </div>
        </div>
      ) : <ul className="wk-wrap mt-8 flex flex-wrap items-start justify-center gap-x-14 gap-y-8">{now.map((p) => <Logo key={p.id} p={p} />)}</ul>)}
      {past.length > 0 && (
        <div className="wk-wrap mt-10 flex flex-col gap-x-10 gap-y-4 sm:flex-row sm:items-center">
          {now.length > 0 && <h3 className="shrink-0 text-sm font-semibold text-ink-500">Past partners</h3>}
          <ul className="flex flex-wrap items-center gap-x-10 gap-y-5">{past.map((p) => <Logo key={p.id} p={p} small />)}</ul>
        </div>
      )}
    </section>
  )
}

function Logo({ p, copy = false, small = false }: { p: Partner; copy?: boolean; small?: boolean }) {
  const [broken, setBroken] = useState(false)
  const body = (
    <>
      {broken || !p.logo_url ? <span className="flex h-12 items-center font-display text-lg font-bold text-ink-900">{p.name}</span>
        : <img src={p.logo_url} alt={copy ? '' : p.name} loading="lazy" decoding="async" onError={() => setBroken(true)} className={`w-auto object-contain opacity-75 grayscale transition duration-200 group-hover/logo:opacity-100 group-hover/logo:grayscale-0 group-focus-visible/logo:opacity-100 group-focus-visible/logo:grayscale-0 ${small ? 'h-7 max-w-28' : 'h-7 max-w-36 sm:h-9 sm:max-w-40'}`} />}
      {!small && <span className="text-xs text-ink-500">{p.relationship === 'collaborator' ? 'Collaborator' : 'Partner'}</span>}
    </>
  )
  const cls = 'group/logo flex flex-col items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-700'
  return (
    <li className="shrink-0">
      {p.website_url?.startsWith('https://')
        ? <a href={p.website_url} target="_blank" rel="noopener noreferrer" tabIndex={copy ? -1 : undefined} className={cls}>{body}{!copy && <span className="sr-only"> (opens in a new tab)</span>}</a>
        : <span className={cls}>{body}</span>}
    </li>
  )
}
