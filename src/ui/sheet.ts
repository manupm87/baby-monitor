import { h } from '../screen'

// Hoja que sube desde abajo sobre un fondo oscurecido (QR, confirmar, vincular). `el` es la capa entera:
// el que la usa la añade a su pantalla. Abierta, todo lo que está al lado de la capa queda `inert`: nada
// de detrás se puede pulsar, enfocar ni encontrar dos veces.
// El estado es `isOpen`, y cambia al momento con open()/close(): close() suelta a la vez los hermanos
// inertes, la escucha de Escape y el foco, y llama a `onClose`. Lo único que espera es la pintura: al
// cerrarse, la capa lleva `closing` (el fondo se desvanece y la hoja baja, ~220 ms, sin tomar toques) y
// `hidden` se pone al acabar esa animación (o, por si no acaba, a CLOSE_FALLBACK_MS; sin movimiento, al
// momento). Quien la usa lee `isOpen`, nunca `el.hidden`. open() durante la salida la cancela.
// Se cierra también arrastrando la hoja hacia abajo (desde arriba del todo de su contenido): sigue al dedo
// y, al soltar pasados DRAG_CLOSE_PX o con un gesto rápido, se cierra desde donde esté; si no, vuelve.
// Ese arrastre es de la hoja: el navegador no lo ve (ni "tirar para recargar") y no cuenta como toque.
// La capa va al lado de la `.screen`, no dentro (la entrada de la pantalla usa `transform`, que haría de
// la pantalla el bloque contenedor de la capa fija). Hay que cerrarla con close() antes de quitar `el`
// del documento: si no, sus hermanos que se queden seguirían `inert`, y la escucha de Escape seguiría en
// el documento hasta la siguiente tecla. Por eso cada pantalla, al desmontarse, cierra sus hojas.

export type Sheet = { readonly el: HTMLElement; open(): void; close(): void; readonly isOpen: boolean }

export type SheetOptions = { title: string; content: (Node | string)[]; onClose?: () => void }

const CLOSE_FALLBACK_MS = 400 // la salida del CSS dura 220 ms
export const DRAG_CLOSE_PX = 90
const FLICK_PX_PER_MS = 0.5 // soltar bajando a esta velocidad o más cierra aunque no llegue a DRAG_CLOSE_PX
const FLICK_STALE_MS = 100 // si el dedo se paró antes de soltar, no es un gesto rápido
const SLOP_PX = 8 // hasta aquí no se sabe si el dedo arrastra la hoja, desplaza su contenido o toca
const CLICK_AFTER_DRAG_MS = 400 // el clic que algunos navegadores mandan tras un arrastre se descarta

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
  let closing: ReturnType<typeof setTimeout> | undefined // la salida en curso (su plan B)
  let made: Element[] = [] // los hermanos que esta hoja volvió inertes (los que ya lo eran se quedan igual)
  let returnFocus: HTMLElement | null = null
  // El arrastre en curso. `ours`: null mientras no se sabe; true, el arrastre es de la hoja; false, es del
  // navegador (desplazar el contenido de la hoja hacia arriba, o de lado).
  let drag: { id: number; x0: number; y0: number; y: number; at: number; speed: number; dy: number; ours: boolean | null } | null = null
  let noClickUntil = 0

  // Escape se escucha en todo el documento mientras está abierta: el foco puede haber caído en `body`
  // (un botón de la hoja que se oculta, un toque en un hueco) y entonces la tecla no pasa por la hoja.
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    // Quitada del documento sin cerrar: solo se suelta lo que quede (ver arriba).
    if (!el.isConnected) return release()
    close()
  }

  const release = () => {
    document.removeEventListener('keydown', onKey)
    for (const sibling of made) sibling.removeAttribute('inert')
    made = []
  }

  // Lo que dejó el arrastre (la hoja movida, el fondo aclarado), fuera.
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

  // Fin de la salida: ahora sí, oculta.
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
    // Solo si el foco sigue en la hoja o se perdió: no se le quita a nada que lo haya tomado después.
    if (returnFocus?.isConnected && (!document.activeElement || document.activeElement === document.body || el.contains(document.activeElement)))
      returnFocus.focus({ preventScroll: true })
    returnFocus = null
    if (reducedMotion() || !el.isConnected) hide()
    else {
      // Saliendo, no se puede pulsar ni enfocar nada de ella; los toques pasan a lo de debajo (CSS).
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

  // ——— Arrastrar hacia abajo para cerrar ———

  const touchOf = (event: TouchEvent) => (drag ? [...event.changedTouches].find((t) => t.identifier === drag!.id) : undefined)

  panel.addEventListener(
    'touchstart',
    (event) => {
      const touch = event.touches[0]
      if (!opened || event.touches.length !== 1) return void (drag = null)
      // Solo con el contenido arriba del todo: si no, bajar el dedo desplaza el contenido, como siempre.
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
      event.preventDefault() // ni desplazamiento ni "tirar para recargar"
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
    // El arrastre no es un toque: ni el botón donde acaba ni el fondo reciben el clic.
    if (event.cancelable) event.preventDefault()
    noClickUntil = performance.now() + CLICK_AFTER_DRAG_MS
    panel.classList.remove('dragging')
    if (event.type === 'touchend' && (dy > DRAG_CLOSE_PX || (speed >= FLICK_PX_PER_MS && dy > SLOP_PX))) close()
    else {
      // Vuelve a su sitio (con la transición del CSS).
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
