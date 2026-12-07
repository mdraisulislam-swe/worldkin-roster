import { useEffect, useRef, useState } from 'react'

/** Fine-pointer, hover-capable devices only; touch / coarse pointers keep the native cursor. */
const FINE_POINTER = '(hover: hover) and (pointer: fine)'
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

/** Interactive elements that slightly enlarge the pointer. */
const INTERACTIVE =
  'a[href],button,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="switch"],[role="checkbox"],[role="option"],summary,label,select,input[type="checkbox"],input[type="radio"],input[type="submit"],input[type="button"],input[type="reset"]'

/** Pointer silhouette; the tip is the hotspot at (TIP_X, TIP_Y) in SVG units (1 unit = 1px). */
const ARROW = 'M3 2 L18 10.4 L10.9 12.2 L7.5 19.2 Z'
const TIP_X = 3
const TIP_Y = 2

const STREAK_COLOURS = ['#C97855', '#E0A07F', '#A9532F', '#D98E6A']
const MAX_BURSTS = 4

/**
 * WorldKin brand pointer: a forest→sage gradient arrow with a light outline that turns terracotta while
 * pressed, plus a short burst of orange motion streaks from the exact click point. Runs app-wide (mounted
 * once beside the router), sits in the browser top layer so it also stays above modal dialogs, and is
 * purely decorative: pointer-events none, aria-hidden. Touch / coarse pointers keep the native cursor.
 */
export function CustomCursor() {
  const [enabled, setEnabled] = useState(false)
  const layerRef = useRef<HTMLDivElement>(null)
  const pointerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia(FINE_POINTER)
    const sync = () => setEnabled(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    const layer = layerRef.current
    const pointer = pointerRef.current
    if (!enabled || !layer || !pointer) return
    const root = document.documentElement
    root.classList.add('wk-cursor-on')
    const reduced = window.matchMedia(REDUCED_MOTION)

    // Top layer: re-show the popover whenever a modal opens so the pointer stays above it.
    const canPopover = typeof layer.showPopover === 'function'
    const raise = () => {
      if (!canPopover) return
      if (layer.matches(':popover-open')) layer.hidePopover()
      layer.showPopover()
    }
    raise()
    let lastModal: Element | null = null

    let x = 0
    let y = 0
    let frame = 0
    let releaseTimer = 0
    let downAt = 0
    const bursts: HTMLDivElement[] = []

    const paint = () => {
      frame = 0
      pointer.style.transform = `translate3d(${x - TIP_X}px, ${y - TIP_Y}px, 0)`
      const modal = document.querySelector('dialog:modal')
      if (modal !== lastModal) { lastModal = modal; raise() }
    }
    const show = (visible: boolean) => pointer.classList.toggle('is-visible', visible)

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return show(false)
      x = e.clientX
      y = e.clientY
      if (!frame) frame = requestAnimationFrame(paint)
      const target = e.target instanceof Element ? e.target : null
      // Cross-origin iframes draw their own cursor; hide ours there instead of freezing at the edge.
      show(!target?.closest('iframe'))
      pointer.classList.toggle('is-hover', Boolean(target?.closest(INTERACTIVE)))
    }

    const remove = (host: HTMLDivElement) => {
      const i = bursts.indexOf(host)
      if (i !== -1) bursts.splice(i, 1)
      host.remove()
    }
    const burst = (cx: number, cy: number) => {
      const host = document.createElement('div')
      host.className = 'wk-burst'
      host.style.transform = `translate3d(${cx}px, ${cy}px, 0)`
      const count = 7
      let done = 0
      for (let i = 0; i < count; i++) {
        const s = document.createElement('span')
        const angle = (360 / count) * i + (Math.random() * 30 - 15) - 90
        const len = 10 + Math.random() * 12
        const travel = 14 + Math.random() * 12
        s.style.width = `${len}px`
        s.style.setProperty('--c', STREAK_COLOURS[i % STREAK_COLOURS.length])
        host.append(s)
        s.animate(
          [
            // Per-keyframe easing: a fast dart outward, then a gentle fade, so the streaks stay readable.
            { transform: `rotate(${angle}deg) translateX(3px) scaleX(0.2)`, opacity: 1, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
            { transform: `rotate(${angle}deg) translateX(${travel * 0.7}px) scaleX(1)`, opacity: 1, offset: 0.4, easing: 'cubic-bezier(0.4, 0, 0.7, 1)' },
            { transform: `rotate(${angle}deg) translateX(${travel + len * 0.6}px) scaleX(0.35)`, opacity: 0 },
          ],
          { duration: 520 + Math.random() * 120, fill: 'forwards' },
        ).finished.then(() => { if (++done === count) remove(host) }, () => remove(host))
      }
      layer.append(host)
      bursts.push(host)
      // Rapid clicks: keep at most a few bursts alive; the oldest is cleared, never stacked up.
      while (bursts.length > MAX_BURSTS) remove(bursts[0])
    }

    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      // Sync to the press point (a press can arrive without a preceding move), so pointer and burst agree.
      onMove(e)
      if (!pointer.classList.contains('is-visible')) return
      window.clearTimeout(releaseTimer)
      downAt = performance.now()
      pointer.classList.add('is-down')
      if (!reduced.matches) burst(e.clientX, e.clientY)
    }
    const onUp = () => {
      window.clearTimeout(releaseTimer)
      // Keep the orange state visible for a moment even on a very quick click.
      const wait = Math.max(0, 220 - (performance.now() - downAt))
      releaseTimer = window.setTimeout(() => pointer.classList.remove('is-down'), wait)
    }

    const onOut = (e: MouseEvent) => { if (!e.relatedTarget) show(false) }
    const onHidden = () => { if (document.hidden) { show(false); onUp() } }

    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerdown', onDown, { passive: true })
    window.addEventListener('pointerup', onUp, { passive: true })
    window.addEventListener('pointercancel', onUp, { passive: true })
    window.addEventListener('blur', onUp)
    document.addEventListener('mouseout', onOut)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
      root.classList.remove('wk-cursor-on')
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('blur', onUp)
      document.removeEventListener('mouseout', onOut)
      document.removeEventListener('visibilitychange', onHidden)
      cancelAnimationFrame(frame)
      window.clearTimeout(releaseTimer)
      bursts.splice(0).forEach((b) => b.remove())
      if (canPopover && layer.matches(':popover-open')) layer.hidePopover()
    }
  }, [enabled])

  if (!enabled) return null
  return (
    <div ref={layerRef} className="wk-cursor-layer" popover="manual" aria-hidden="true">
      <div ref={pointerRef} className="wk-cursor">
        <svg width="22" height="22" viewBox="0 0 22 22" focusable="false">
          <defs>
            <linearGradient id="wk-cursor-green" x1="3" y1="2" x2="14" y2="18" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#A9BDA9" />
              <stop offset="0.55" stopColor="#183F35" />
              <stop offset="1" stopColor="#0F2C25" />
            </linearGradient>
            <linearGradient id="wk-cursor-orange" x1="3" y1="2" x2="14" y2="18" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#E0A07F" />
              <stop offset="0.55" stopColor="#C97855" />
              <stop offset="1" stopColor="#A9532F" />
            </linearGradient>
          </defs>
          <path d={ARROW} fill="url(#wk-cursor-green)" stroke="#F5F3EC" strokeWidth="1.5" strokeLinejoin="round" />
          <path className="wk-cursor-press" d={ARROW} fill="url(#wk-cursor-orange)" stroke="#F5F3EC" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      </div>
    </div>
  )
}
