import { h } from '../screen'

// A sheet that slides up from the bottom over a dimmed backdrop (QR, confirm, pair). `el` is the whole
// layer: whoever uses it adds it to their screen. While open, everything next to the layer is `inert`:
// nothing behind it can be pressed, focused or found twice.
// The state is `isOpen`, and it changes immediately with open()/close(): close() releases the inert
// siblings, the Escape listener and the focus all at once, and calls `onClose`. The only thing that waits
// is the painting: on closing, the layer gets `closing` (the backdrop fades and the sheet slides down,
// ~220 ms, without taking taps) and `hidden` is set when that animation ends (or, in case it doesn't, at
// CLOSE_FALLBACK_MS; with reduced motion, immediately). Users read `isOpen`, never `el.hidden`. open()
// during the exit cancels it.
// It also closes by dragging the sheet down (from the very top of its content): it follows the finger and,
// when released past DRAG_CLOSE_PX or with a quick flick, it closes from wherever it is; otherwise it
// goes back.
// That drag belongs to the sheet: the browser doesn't see it (no "pull to refresh" either) and it doesn't
// count as a tap.
// The layer sits next to the `.screen`, not inside it (the screen's entrance uses `transform`, which would
// make the screen the containing block of the fixed layer). It must be closed with close() before `el` is
// removed from the document: otherwise its remaining siblings would stay `inert`, and the Escape listener
// would stay on the document until the next key press. That is why every screen closes its sheets when
// it unmounts.

export type Sheet = { readonly el: HTMLElement; open(): void; close(): void; readonly isOpen: boolean }

export type SheetOptions = { title: string; content: (Node | string)[]; onClose?: () => void }

const CLOSE_FALLBACK_MS = 400 // the CSS exit takes 220 ms
export const DRAG_CLOSE_PX = 90
const FLICK_PX_PER_MS = 0.5 // releasing while moving down at this speed or more closes even short of DRAG_CLOSE_PX
const FLICK_STALE_MS = 100 // if the finger stopped before releasing, it isn't a flick
const SLOP_PX = 8 // up to here it's unknown whether the finger drags the sheet, scrolls its content or taps
const CLICK_AFTER_DRAG_MS = 400 // the click some browsers send after a drag is discarded

let sheets = 0

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export function createSheet({ title, content, onClose }: SheetOptions): Sheet {
  const titleId = `sheet-title-${++sheets}`
  const scrim = h('div', { className: 'sheet-scrim' })
  const panel = h(
    'div',
    { className: 'sheet', tabIndex: -1 },
    h('span', { className: 'sheet-grab' }),
    h('h2', { className: 'sheet-title', id: titleId, textContent: title }),
    ...content,
  )
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-modal', 'true')
  panel.setAttribute('aria-labelledby', titleId)
  const el = h('div', { className: 'sheet-layer', hidden: true }, scrim, panel)

  let opened = false
  let closing: ReturnType<typeof setTimeout> | undefined // the exit in progress (its fallback)
  let made: Element[] = [] // the siblings this sheet made inert (those that already were stay as they were)
  let returnFocus: HTMLElement | null = null
  // The drag in progress. `ours`: null while unknown; true, the drag belongs to the sheet; false, to the
  // browser (scrolling the sheet's content up, or sideways).
  let drag: { id: number; x0: number; y0: number; y: number; at: number; speed: number; dy: number; ours: boolean | null } | null = null
  let noClickUntil = 0

  // Escape is listened for on the whole document while open: focus may have fallen to `body` (a sheet
  // button that gets hidden, a tap on empty space) and then the key doesn't go through the sheet.
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    // Removed from the document without closing: just release whatever is left (see above).
    if (!el.isConnected) return release()
    close()
  }

  const release = () => {
    document.removeEventListener('keydown', onKey)
    for (const sibling of made) sibling.removeAttribute('inert')
    made = []
  }

  // Clear what the drag left behind (the sheet moved, the backdrop lightened).
  const unmove = () => {
    panel.classList.remove('dragging')
    panel.style.transform = ''
    scrim.style.opacity = ''
  }

  const stopClosing = () => {
    clearTimeout(closing)
    closing = undefined
    panel.removeEventListener('animationend', onExitEnd)
    el.classList.remove('closing')
    el.inert = false
  }

  // End of the exit: now it is hidden.
  const hide = () => {
    stopClosing()
    el.hidden = true
    unmove()
  }

  const onExitEnd = (event: AnimationEvent) => {
    if (event.target === panel) hide()
  }

  const close = () => {
    if (!opened) return
    opened = false
    drag = null
    release()
    // Only if focus is still in the sheet or was lost: it isn't taken from anything that took it since.
    if (returnFocus?.isConnected && (!document.activeElement || document.activeElement === document.body || el.contains(document.activeElement)))
      returnFocus.focus({ preventScroll: true })
    returnFocus = null
    if (reducedMotion() || !el.isConnected) hide()
    else {
      // While exiting, nothing in it can be pressed or focused; taps go through to what is below (CSS).
      el.inert = true
      el.classList.add('closing')
      panel.addEventListener('animationend', onExitEnd)
      closing = setTimeout(hide, CLOSE_FALLBACK_MS)
    }
    onClose?.()
  }

  const open = () => {
    if (opened) return
    stopClosing()
    unmove()
    opened = true
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    made = [...(el.parentElement?.children ?? [])].filter((sibling) => sibling !== el && !sibling.hasAttribute('inert'))
    for (const sibling of made) sibling.setAttribute('inert', '')
    el.hidden = false
    document.addEventListener('keydown', onKey)
    panel.focus({ preventScroll: true })
  }

  scrim.addEventListener('click', close)

  // ——— Drag down to close ———

  const touchOf = (event: TouchEvent) => (drag ? [...event.changedTouches].find((t) => t.identifier === drag!.id) : undefined)

  panel.addEventListener(
    'touchstart',
    (event) => {
      const touch = event.touches[0]
      if (!opened || event.touches.length !== 1) return void (drag = null)
      // Only with the content scrolled to the very top: otherwise moving the finger down scrolls the
      // content, as usual.
      drag = { id: touch.identifier, x0: touch.clientX, y0: touch.clientY, y: touch.clientY, at: event.timeStamp, speed: 0, dy: 0, ours: panel.scrollTop <= 0 ? null : false }
    },
    { passive: true },
  )

  panel.addEventListener(
    'touchmove',
    (event) => {
      const touch = touchOf(event)
      if (!drag || drag.ours === false || !touch) return
      const dy = touch.clientY - drag.y0
      const dx = touch.clientX - drag.x0
      if (drag.ours === null) {
        if (Math.abs(dy) < SLOP_PX && Math.abs(dx) < SLOP_PX) return
        drag.ours = dy > 0 && dy > Math.abs(dx) && panel.scrollTop <= 0
        if (!drag.ours) return
        panel.classList.add('dragging')
      }
      event.preventDefault() // no scrolling and no "pull to refresh"
      const elapsed = event.timeStamp - drag.at
      if (elapsed > 0) drag.speed = (touch.clientY - drag.y) / elapsed
      drag.y = touch.clientY
      drag.at = event.timeStamp
      drag.dy = Math.max(0, dy)
      panel.style.transform = `translateY(${drag.dy}px)`
      scrim.style.opacity = String(Math.max(0, 1 - drag.dy / Math.max(1, panel.offsetHeight)))
    },
    { passive: false },
  )

  const endDrag = (event: TouchEvent) => {
    const touch = touchOf(event)
    if (!drag || !touch) return
    const { ours, dy, at } = drag
    const speed = event.timeStamp - at > FLICK_STALE_MS ? 0 : drag.speed
    drag = null
    if (!ours) return
    // The drag isn't a tap: neither the button where it ends nor the backdrop get the click.
    if (event.cancelable) event.preventDefault()
    noClickUntil = performance.now() + CLICK_AFTER_DRAG_MS
    panel.classList.remove('dragging')
    if (event.type === 'touchend' && (dy > DRAG_CLOSE_PX || (speed >= FLICK_PX_PER_MS && dy > SLOP_PX))) close()
    else {
      // Back to its place (with the CSS transition).
      panel.style.transform = ''
      scrim.style.opacity = ''
    }
  }
  panel.addEventListener('touchend', endDrag, { passive: false })
  panel.addEventListener('touchcancel', endDrag, { passive: false })
  el.addEventListener(
    'click',
    (event) => {
      if (performance.now() >= noClickUntil) return
      event.preventDefault()
      event.stopPropagation()
    },
    true,
  )

  return {
    el,
    open,
    close,
    get isOpen() {
      return opened
    },
  }
}
