import { formatDateTime } from '../lib/format'
import type { OwnCorrection } from '../lib/attendance'

/** The volunteer's own corrections with their reasons. Evidence is never part of this data. */
export function CorrectionsList({ items }: { items: OwnCorrection[] }) {
  return (
    <section aria-labelledby="corr-h">
      <h2 id="corr-h" className="mb-1 text-xl font-semibold">Corrections</h2>
      <p className="mb-3 text-sm text-ink-500">Made by a Worldkin administrator. The original entry is kept; the hours above include these corrections.</p>
      <ul className="flex flex-col gap-2">
        {items.map((c) => (
          <li key={c.id} className="rounded-xl border border-neutral-100 bg-white p-4 text-sm [overflow-wrap:anywhere]">
            <p className="font-medium">{c.kind === 'no_show_reversed' ? `No-show changed to attended: ${Number(c.hours_after)} h` : Number(c.hours_after) === 0 ? `Attendance reversed (${Number(c.hours_before)} → 0 h)` : `${Number(c.hours_before)} → ${Number(c.hours_after)} h`}
              <span className="font-normal text-ink-500"> · {formatDateTime(c.created_at)}</span></p>
            {c.reason && <p className="text-ink-700">Reason: {c.reason}</p>}
          </li>
        ))}
      </ul>
    </section>
  )
}
