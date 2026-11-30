import { Button } from './ui'

/** A full list may be cut off: says so and loads more (the server returns at most 1000 rows). */
export function ShowMore({ count, limit, busy, onMore }: { count: number | undefined; limit: number; busy?: boolean; onMore: (limit: number) => void }) {
  if (count === undefined || count < limit) return null
  return limit >= 1000
    ? <p className="text-sm text-ink-500">Only the first 1000 are shown.</p>
    : <div className="flex flex-wrap items-center gap-3"><span className="text-sm text-ink-500">{count} shown; there may be more.</span><Button size="sm" variant="secondary" busy={busy} onClick={() => onMore(Math.min(1000, limit + 200))}>Show more</Button></div>
}
