import { useRef, useState } from 'react'
import { toAppError } from '../lib/errors'
import { MODERATION_V2_LIVE, escalateModeration, escalationText, type CaseKind } from '../lib/moderation'
import { Button } from './ui'
import { useDialog } from './dialog'

/** Shown for a case the administrator is involved in (wk30). Nothing while switched off. */
export function EscalateCase({ kind, id }: { kind: CaseKind; id: string }) {
  const dialog = useDialog()
  const busy = useRef(false)
  const [saving, setSaving] = useState(false)
  const [text, setText] = useState<string | null>(null)
  if (!MODERATION_V2_LIVE) return null
  async function ask() {
    if (busy.current) return
    busy.current = true
    try {
      const note = await dialog.prompt({ title: 'Ask for an independent decision?', label: 'Why (administrators only)', confirmLabel: 'Ask', validate: (v) => (v.trim().length >= 10 && v.trim().length <= 500 ? null : 'Use 10 to 500 characters.') })
      if (!note) return
      setSaving(true)
      setText(escalationText(await escalateModeration(kind, id, note.trim())))
    } catch (err) { setText(toAppError(err).message) } finally { busy.current = false; setSaving(false) }
  }
  return (
    <div className="mt-3 flex flex-col items-start gap-2">
      <p className="text-sm text-amber-800">You are involved in this case, so another administrator must decide. It stays as it is until then.</p>
      <Button size="sm" variant="secondary" busy={saving} onClick={() => void ask()}>Ask for an independent decision</Button>
      <p aria-live="polite" className="text-sm text-ink-700 empty:hidden">{text}</p>
    </div>
  )
}
