import { useState } from 'react'
import type { Enums } from '../lib/database.types'
import type { CausePhoto } from '../lib/causeImages'
import { CoverBand } from './CoverBand'

/**
 * Uploaded banner when present (and loadable; decorative, alt=""); else the optional cause photo (home page only,
 * lazy-loaded, described); otherwise the cause-coloured band. Without `fallback` the behaviour is unchanged.
 */
export function CoverImage({ url, cause, className, fallback }: { url?: string | null; cause: Enums<'cause_category'>; className: string; fallback?: CausePhoto }) {
  const [failed, setFailed] = useState<string[]>([])
  const src = url && !failed.includes(url) ? url : fallback && !failed.includes(fallback.src) ? fallback.src : null
  if (!src) return <CoverBand cause={cause} className={className} />
  const isFallback = src !== url
  return <img src={src} alt={isFallback ? fallback!.alt : ''} loading={isFallback ? 'lazy' : undefined} className={`w-full object-cover ${className}`} onError={() => setFailed((f) => [...f, src])} />
}
