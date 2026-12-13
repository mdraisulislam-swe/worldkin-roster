import { useEffect, useRef, type ReactNode } from 'react'
import { Constants } from '../../lib/database.types'
import { CAUSE_LABELS, MODE_LABELS } from '../../lib/format'
import { COUNTRY_OPTIONS } from '../../lib/geo'
import { COMPENSATION_LABELS, COMPENSATION_TYPES } from '../../lib/platform'
import { EMPTY_FILTERS, countActive, fieldCls, type DiscoverFilters } from '../../lib/discover'
import { Button } from '../ui'
import { Icon } from '../Icon'

const chip = (on: boolean) =>
  `inline-flex min-h-10 items-center rounded-full border px-3.5 text-sm font-medium transition-colors ${on ? 'border-brand-700 bg-brand-700 text-white' : 'border-line bg-white text-ink-700 hover:border-brand-600'}`
const legend = 'mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-ink-500'

function ChipGroup<T extends string>({ label, value, options, onChange }: { label: string; value: T | ''; options: { value: T | ''; label: string }[]; onChange: (v: T | '') => void }) {
  return (
    <fieldset>
      <legend className={legend}>{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o.value || 'any'} type="button" aria-pressed={value === o.value} className={chip(value === o.value)} onClick={() => onChange(o.value)}>{o.label}</button>
        ))}
      </div>
    </fieldset>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className={`block ${legend}`}>{label}</span>{children}</label>
}

/**
 * The one set of filter controls, used by the desktop sidebar and the mobile bottom sheet, so both always offer the
 * same filters. Edits a draft; nothing is applied until the caller's Apply / Show results.
 */
export function FilterFields({ draft, onChange, idPrefix }: { draft: DiscoverFilters; onChange: (f: DiscoverFilters) => void; idPrefix: string }) {
  const set = <K extends keyof DiscoverFilters>(k: K, v: DiscoverFilters[K]) => onChange({ ...draft, [k]: v })
  return (
    <div className="flex flex-col gap-5">
      <Field label="Cause">
        <select className={fieldCls} value={draft.cause} onChange={(e) => set('cause', e.target.value as DiscoverFilters['cause'])}>
          <option value="">Any cause</option>
          {Constants.public.Enums.cause_category.map((c) => <option key={c} value={c}>{CAUSE_LABELS[c]}</option>)}
        </select>
      </Field>
      <ChipGroup label="Work arrangement" value={draft.mode} onChange={(v) => set('mode', v)}
        options={[{ value: '', label: 'Any' }, ...Constants.public.Enums.opportunity_mode.map((m) => ({ value: m, label: MODE_LABELS[m] }))]} />
      <ChipGroup label="Type" value={draft.comp} onChange={(v) => set('comp', v)}
        options={[{ value: '', label: 'Any' }, ...COMPENSATION_TYPES.map((c) => ({ value: c, label: COMPENSATION_LABELS[c] }))]} />
      <Field label="Country">
        <select className={fieldCls} value={draft.country} onChange={(e) => set('country', e.target.value)}>
          <option value="">Any country</option>
          {draft.country && !COUNTRY_OPTIONS.some((c) => c.value === draft.country) && <option value={draft.country}>{draft.country}</option>}
          {COUNTRY_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </Field>
      <Field label="City">
        <input className={fieldCls} value={draft.city} onChange={(e) => set('city', e.target.value)} placeholder="Any city" autoComplete="address-level2" />
      </Field>
      <Field label="Skill">
        <input className={fieldCls} value={draft.skill} onChange={(e) => set('skill', e.target.value)} placeholder="e.g. first aid" />
      </Field>
      <Field label="Shifts from">
        <input className={fieldCls} type="date" value={draft.from} onChange={(e) => set('from', e.target.value)} />
      </Field>
      <fieldset>
        <legend className={legend}>Availability</legend>
        <label htmlFor={`${idPrefix}-open`} className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] text-ink-900">
          <input id={`${idPrefix}-open`} type="checkbox" className="h-5 w-5 accent-brand-700" checked={draft.open} onChange={(e) => set('open', e.target.checked)} />
          Only with open seats
        </label>
      </fieldset>
    </div>
  )
}


/** Desktop sidebar (lg and up). */
export function FilterSidebar({ draft, onChange, onApply, dirty, active }: { draft: DiscoverFilters; onChange: (f: DiscoverFilters) => void; onApply: (f: DiscoverFilters) => void; dirty: boolean; active: number }) {
  return (
    <form aria-label="Filters" className="rounded-2xl border border-neutral-100 bg-white p-5 shadow-[0_1px_2px_rgba(20,26,34,0.04)]" onSubmit={(e) => { e.preventDefault(); onApply(draft) }}>
      <div className="mb-4 flex items-center justify-between border-b border-neutral-100 pb-3">
        <h2 className="text-base font-bold text-ink-900">Filters</h2>
        <button type="button" disabled={active === 0 && !dirty} className="min-h-9 rounded-lg px-2 text-sm font-medium text-brand-700 hover:bg-brand-50 disabled:text-ink-500/60 disabled:hover:bg-transparent"
          onClick={() => onApply({ ...EMPTY_FILTERS, q: draft.q })}>Reset</button>
      </div>
      <FilterFields draft={draft} onChange={onChange} idPrefix="side" />
      <Button type="submit" className="mt-6 w-full" disabled={!dirty}>Apply filters</Button>
    </form>
  )
}

/** Mobile/tablet bottom sheet (below lg), a modal <dialog>: focus stays inside, Esc and the backdrop close it. */
export function FilterSheet({ open, onClose, draft, onChange, onApply, active }: {
  open: boolean; onClose: () => void; draft: DiscoverFilters; onChange: (f: DiscoverFilters) => void; onApply: (f: DiscoverFilters) => void; active: number
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) { d.showModal(); document.documentElement.style.overflow = 'hidden' }
    if (!open && d.open) d.close()
    return () => { document.documentElement.style.overflow = '' }
  }, [open])
  const draftCount = countActive(draft)
  return (
    <dialog ref={ref} aria-labelledby="filter-sheet-h" onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      className="fixed inset-x-0 bottom-0 top-auto m-0 flex max-h-[88dvh] w-full max-w-full flex-col rounded-t-2xl bg-white p-0 text-ink-900 shadow-2xl backdrop:bg-ink-900/45 [&:not([open])]:hidden">
      <div className="flex items-center justify-between border-b border-neutral-100 px-5 pb-3 pt-2">
        <span aria-hidden className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-neutral-100" />
        <h2 id="filter-sheet-h" className="mt-3 text-lg font-bold">Filters <span className="text-sm font-medium text-ink-500">{draftCount ? `${draftCount} selected` : 'None selected'}</span></h2>
        <button type="button" aria-label="Close filters" className="mt-3 grid h-11 w-11 place-items-center rounded-full border border-line" onClick={onClose}><Icon name="x" size={20} /></button>
      </div>
      <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-5">
        <FilterFields draft={draft} onChange={onChange} idPrefix="sheet" />
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-3 border-t border-neutral-100 px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button variant="secondary" disabled={draftCount === 0 && active === 0} onClick={() => onChange({ ...EMPTY_FILTERS, q: draft.q })}>Reset</Button>
        <Button onClick={() => { onApply(draft); onClose() }}>Show results</Button>
      </div>
    </dialog>
  )
}
