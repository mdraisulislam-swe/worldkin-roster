import { categoryOf } from '../lib/categories'
import { CAUSE_LABELS } from '../lib/format'
import type { Enums } from '../lib/database.types'
import { Icon } from './Icon'

type Cause = Enums<'cause_category'> | null | undefined

/** Category icon in a soft rounded box. Decorative beside the written category; pass `label` where it stands alone. */
export function CategoryIcon({ cause, size = 40, shape = 'rounded-xl', label = false }: { cause: Cause; size?: number; shape?: string; label?: boolean }) {
  const c = categoryOf(cause), name = cause ? CAUSE_LABELS[cause] : 'Category not given'
  return (
    <span {...(label ? { role: 'img', 'aria-label': name, title: name } : { 'aria-hidden': true })} className={`grid shrink-0 place-items-center ${shape}`} style={{ width: size, height: size, background: c.bg, color: c.ink }}>
      <Icon name={c.icon} size={Math.round(size * 0.52)} />
    </span>
  )
}

/** Written category with its small icon, for a line of text. Nothing when there is no category. */
export function CategoryText({ cause, size = 15 }: { cause: Cause; size?: number }) {
  if (!cause) return null
  const c = categoryOf(cause)
  return <span className="inline-flex items-center gap-1.5 align-middle"><span className="inline-flex" style={{ color: c.ink }}><Icon name={c.icon} size={size} /></span>{CAUSE_LABELS[cause]}</span>
}
