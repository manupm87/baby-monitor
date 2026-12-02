import { h } from '../screen'

// Hoja que sube desde abajo sobre un fondo oscurecido (QR, confirmar). `el` es la capa entera: el que la
// usa la añade a su pantalla. Abierta, todo lo que está al lado de la capa queda `inert`: nada de detrás
// se puede pulsar, enfocar ni encontrar dos veces. El atributo `hidden` de `el` es el estado y cambia al
// momento con open()/close(); la entrada la anima el CSS al aparecer.

export type Sheet = { readonly el: HTMLElement; open(): void; close(): void; readonly isOpen: boolean }

export type SheetOptions = { title: string; content: (Node | string)[]; onClose?: () => void }

let sheets = 0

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

  let made: Element[] = [] // los hermanos que esta hoja volvió inertes (los que ya lo eran se quedan igual)
  let returnFocus: HTMLElement | null = null

  const close = () => {
    if (el.hidden) return
    el.hidden = true
    for (const sibling of made) sibling.removeAttribute('inert')
    made = []
    // Solo si el foco sigue en la hoja o se perdió: no se le quita a nada que lo haya tomado después.
    if (returnFocus?.isConnected && (!document.activeElement || document.activeElement === document.body || el.contains(document.activeElement)))
      returnFocus.focus({ preventScroll: true })
    returnFocus = null
    onClose?.()
  }

  const open = () => {
    if (!el.hidden) return
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    made = [...(el.parentElement?.children ?? [])].filter((sibling) => sibling !== el && !sibling.hasAttribute('inert'))
    for (const sibling of made) sibling.setAttribute('inert', '')
    el.hidden = false
    panel.focus({ preventScroll: true })
  }

  scrim.addEventListener('click', close)
  el.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close()
  })

  return {
    el,
    open,
    close,
    get isOpen() {
      return !el.hidden
    },
  }
}
