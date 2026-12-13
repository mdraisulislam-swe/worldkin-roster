import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Constants } from '../../lib/database.types'
import { CAUSE_LABELS, MODE_LABELS } from '../../lib/format'
import { COMPENSATION_LABELS, COMPENSATION_TYPES } from '../../lib/platform'
import { EMPTY_EVENT_FILTERS, countEventFilters, type EventFilters } from '../../lib/eventFilters'
import { Button } from '../ui'
import { Icon } from '../Icon'

type Opt = { value: string; label: string }
const CAUSE_OPTS: Opt[] = Constants.public.Enums.cause_category.map((c) => ({ value: c, label: CAUSE_LABELS[c] }))
const MODE_OPTS: Opt[] = Constants.public.Enums.opportunity_mode.map((m) => ({ value: m, label: MODE_LABELS[m] }))
const COMP_OPTS: Opt[] = COMPENSATION_TYPES.map((c) => ({ value: c, label: COMPENSATION_LABELS[c] }))
const STATUS_OPTS: Opt[] = [{ value: 'upcoming', label: 'Upcoming' }, { value: 'completed', label: 'Completed' }]

/** Desktop pill select: a native <select> (keyboard and screen-reader friendly) styled as a filter pill. */
function PillSelect({ label, value, options, onChange }: { label: string; value: string; options: Opt[]; onChange: (v: string) => void }) {
  return (
    <label className="relative inline-flex">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}
        className={`min-h-10 appearance-none rounded-full border py-1.5 pl-4 pr-9 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-brand-600/25 ${value ? 'border-brand-700 bg-brand-50 text-brand-800' : 'border-line bg-white text-ink-900 hover:border-brand-600'}`}>
        <option value="">{label}</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <Icon name="chevron-right" size={14} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 rotate-90 text-ink-500" />
    </label>
  )
}

/** Filter bar (desktop): pill selects. Every change applies at once. */
export function EventFilterBar({ f, places, onChange }: { f: EventFilters; places: Opt[]; onChange: (f: EventFilters) => void }) {
  const set = (k: keyof EventFilters) => (v: string) => onChange({ ...f, [k]: v })
  return (
    <div role="group" aria-label="Filter events" className="flex flex-wrap items-center gap-2">
      <PillSelect label="Cause" value={f.cause} options={CAUSE_OPTS} onChange={set('cause')} />
      <PillSelect label="Location" value={f.place} options={places} onChange={set('place')} />
      <PillSelect label="Mode" value={f.mode} options={MODE_OPTS} onChange={set('mode')} />
      <PillSelect label="Compensation" value={f.comp} options={COMP_OPTS} onChange={set('comp')} />
      <PillSelect label="Status" value={f.status} options={STATUS_OPTS} onChange={set('status')} />
    </div>
  )
}

const chipCls = (on: boolean) => `inline-flex min-h-10 items-center rounded-full border px-3.5 text-sm font-medium transition-colors ${on ? 'border-brand-700 bg-brand-700 text-white' : 'border-line bg-white text-ink-700 hover:border-brand-600'}`
function ChipGroup({ label, value, options, onChange }: { label: string; value: string; options: Opt[]; onChange: (v: string) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-ink-500">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={value === o.value} className={chipCls(value === o.value)} onClick={() => onChange(value === o.value ? '' : o.value)}>{o.label}</button>
        ))}
      </div>
    </fieldset>
  )
}

/** Mobile filter sheet: edits a draft of the same state; "Show events" applies it. */
export function EventFilterSheet({ open, onClose, f, places, onApply }: { open: boolean; onClose: () => void; f: EventFilters; places: Opt[]; onApply: (f: EventFilters) => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(f)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) { setDraft(f); d.showModal(); document.documentElement.style.overflow = 'hidden' }
    if (!open && d.open) d.close()
    return () => { document.documentElement.style.overflow = '' }
  }, [open, f])
  const set = (k: keyof EventFilters) => (v: string) => setDraft((d) => ({ ...d, [k]: v }))
  const n = countEventFilters(draft)
  return (
    <dialog ref={ref} aria-labelledby="event-sheet-h" onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      className="fixed inset-x-0 bottom-0 top-auto m-0 flex max-h-[88dvh] w-full max-w-full flex-col rounded-t-2xl bg-white p-0 text-ink-900 shadow-2xl backdrop:bg-ink-900/45 [&:not([open])]:hidden">
      <div className="relative flex items-center justify-between border-b border-neutral-100 px-5 pb-3 pt-5">
        <span aria-hidden className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-neutral-100" />
        <h2 id="event-sheet-h" className="font-display text-xl font-bold">Filters <span className="font-sans text-sm font-medium text-ink-500">{n ? `${n} selected` : 'None selected'}</span></h2>
        <button type="button" aria-label="Close filters" className="grid h-11 w-11 place-items-center rounded-full border border-line" onClick={onClose}><Icon name="x" size={20} /></button>
      </div>
      <div className="flex flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-5 py-5">
        <ChipGroup label="Cause" value={draft.cause} options={CAUSE_OPTS} onChange={set('cause')} />
        <ChipGroup label="Mode" value={draft.mode} options={MODE_OPTS} onChange={set('mode')} />
        <ChipGroup label="Compensation" value={draft.comp} options={COMP_OPTS} onChange={set('comp')} />
        <ChipGroup label="Status" value={draft.status} options={STATUS_OPTS} onChange={set('status')} />
        {places.length > 0 && (
          <label className="block">
            <span className="mb-2 block text-xs font-semibold uppercase tracking-[0.08em] text-ink-500">Location</span>
            <select value={draft.place} onChange={(e) => set('place')(e.target.value)} className="min-h-11 w-full rounded-lg border border-line bg-white px-3 text-[15px] outline-none focus:border-brand-600 focus:ring-3 focus:ring-brand-600/25">
              <option value="">Anywhere</option>
              {places.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-3 border-t border-neutral-100 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button variant="secondary" disabled={n === 0} onClick={() => setDraft({ ...EMPTY_EVENT_FILTERS, q: draft.q })}>Reset</Button>
        <Button onClick={() => { onApply(draft); onClose() }}>Show events</Button>
      </div>
    </dialog>
  )
}

/** Active filters as removable chips, with Reset all. */
export function ActiveEventChips({ chips, onRemove, onReset, trailing }: { chips: { key: keyof EventFilters; label: string }[]; onRemove: (k: keyof EventFilters) => void; onReset: () => void; trailing?: ReactNode }) {
  if (chips.length === 0) return trailing ? <div className="flex items-center gap-3">{trailing}</div> : null
  return (
    <ul aria-label="Active filters" className="flex flex-wrap items-center gap-2">
      {chips.map((c) => (
        <li key={c.key}>
          <button type="button" onClick={() => onRemove(c.key)} aria-label={`Remove filter: ${c.label}`}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-mint-100 px-3 text-sm font-semibold text-forest-900 hover:bg-sage-200">
            {c.label}<Icon name="x" size={14} />
          </button>
        </li>
      ))}
      <li><button type="button" onClick={onReset} className="min-h-9 px-2 text-sm font-semibold text-brand-700 hover:underline">Reset all</button></li>
      {trailing && <li className="ml-auto">{trailing}</li>}
    </ul>
  )
}
