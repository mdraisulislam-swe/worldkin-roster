import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Icon } from './Icon'
import { Button } from './ui'
import { imageOutcome, type OldFile } from '../lib/media'
import { validateImage } from '../lib/imageClean'
import { toAppError } from '../lib/errors'

type Shape = 'round' | 'square' | 'banner'
const FRAME: Record<Shape, string> = {
  round: 'h-20 w-20 rounded-full',
  square: 'h-20 w-20 rounded-xl',
  banner: 'aspect-[16/5] w-full rounded-xl',
}

/**
 * Image picker with preview before saving: choose → preview → Save / Cancel; Change and Remove for an
 * existing image. Validates type and size before any upload. Supabase uploads report no byte progress,
 * so progress is shown as an "Uploading…" status. A broken image URL falls back to `fallback`.
 */
export function ImageUpload({ label, url, shape, fallback, hint, onSave, onRemove, disabled }: {
  label: string; url: string | null | undefined; shape: Shape; fallback: ReactNode; hint?: string
  onSave: (file: File) => Promise<OldFile>; onRemove?: () => Promise<OldFile>; disabled?: boolean
}) {
  const inputId = useId()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState<'save' | 'remove' | null>(null)
  const [msg, setMsg] = useState<{ tone: 'error' | 'success' | 'warning'; text: string } | null>(null)
  const [broken, setBroken] = useState<string | null>(null)

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  function choose(f: File | undefined) {
    if (input.current) input.current.value = ''
    if (!f) return
    const problem = validateImage(f)
    if (problem) { setMsg({ tone: 'error', text: problem }); return }
    setMsg(null); setFile(f); setPreview(URL.createObjectURL(f))
  }
  function cancel() { setFile(null); setPreview(null) }
  async function save() {
    if (!file) return
    setBusy('save'); setMsg(null)
    try { const old = await onSave(file); setFile(null); setPreview(null); setMsg(imageOutcome('save', old)) }
    catch (e) { setMsg({ tone: 'error', text: toAppError(e).message }) }
    finally { setBusy(null) }
  }
  async function remove() {
    if (!onRemove) return
    setBusy('remove'); setMsg(null)
    try { setMsg(imageOutcome('remove', await onRemove())) }
    catch (e) { setMsg({ tone: 'error', text: toAppError(e).message }) }
    finally { setBusy(null) }
  }

  const shown = preview ?? (url && url !== broken ? url : null)
  return (
    <div className={shape === 'banner' ? 'flex flex-col gap-3' : 'flex flex-wrap items-center gap-4'}>
      <div className={`relative shrink-0 overflow-hidden border border-neutral-100 bg-neutral-100 ${FRAME[shape]}`}>
        {shown
          ? <img src={shown} alt={preview ? `${label} preview` : label} className="h-full w-full object-cover" onError={() => setBroken(url ?? null)} />
          : <div className="h-full w-full">{fallback}</div>}
        {busy && <span role="status" className="absolute inset-0 grid place-items-center bg-white/75 text-xs font-semibold text-ink-900">{busy === 'save' ? 'Uploading…' : 'Removing…'}</span>}
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          {file ? (
            <>
              <Button size="sm" busy={busy === 'save'} onClick={() => void save()}><Icon name="check" size={16} />Save {label.toLowerCase()}</Button>
              <Button size="sm" variant="secondary" disabled={!!busy} onClick={cancel}>Cancel</Button>
            </>
          ) : (
            <>
              <label htmlFor={inputId} aria-disabled={disabled || !!busy}
                className={`inline-flex min-h-9 items-center gap-2 rounded-lg border border-[#d5d9d2] bg-white px-3 text-sm font-semibold text-ink-900 focus-within:ring-3 focus-within:ring-brand-600/25 ${disabled || busy ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:border-brand-600'}`}>
                <Icon name="layers" size={16} />{url ? `Change ${label.toLowerCase()}` : `Upload ${label.toLowerCase()}`}
                <input ref={input} id={inputId} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={disabled || !!busy}
                  onChange={(e) => choose(e.currentTarget.files?.[0])} />
              </label>
              {url && onRemove && <Button size="sm" variant="ghost" busy={busy === 'remove'} disabled={disabled || !!busy} onClick={() => void remove()}>Remove</Button>}
            </>
          )}
        </div>
        <span className="text-xs text-ink-500">{file ? 'Preview — not saved yet.' : hint ?? 'PNG, JPG or WebP · up to 2 MB'}</span>
        <span aria-live="polite" className={`text-sm empty:hidden ${msg?.tone === 'error' ? 'text-rose-700' : msg?.tone === 'warning' ? 'text-amber-800' : 'text-emerald-800'}`}>{msg?.text}</span>
      </div>
    </div>
  )
}
