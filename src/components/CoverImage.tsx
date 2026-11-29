import { useState } from 'react'
import type { Enums } from '../lib/database.types'
import { CoverBand } from './CoverBand'

/** Uploaded banner when present (and loadable); otherwise the cause-coloured band. Decorative (alt=""). */
export function CoverImage({ url, cause, className }: { url?: string | null; cause: Enums<'cause_category'>; className: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (!url || failed === url) return <CoverBand cause={cause} className={className} />
  return <img src={url} alt="" className={`w-full object-cover ${className}`} onError={() => setFailed(url)} />
}
