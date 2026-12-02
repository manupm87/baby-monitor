import { drawQr } from '../qr'
import { h } from '../screen'
import { T } from '../texts'
import { createSheet, type Sheet } from './sheet'

export const COPIED_MS = 2500

// La hoja para añadir otro dispositivo: el QR y, para enviarlo a un ordenador o por un mensaje, el mismo
// enlace para copiar. `url` se pide al abrir y al copiar (siempre el enlace de ahora).
export function createQrSheet({ url, onClose }: { url: () => string; onClose?: () => void }): Sheet {
  const canvas = h('canvas', { className: 'qr-card' })
  const copy = h('button', { type: 'button', className: 'btn', textContent: T['qr copiar'] })
  const close = h('button', { type: 'button', className: 'btn', textContent: T['cerrar'] })
  // Si el navegador no deja copiar, el enlace se enseña para copiarlo a mano.
  const link = h('input', { type: 'text', className: 'qr-link', readOnly: true, hidden: true })
  link.setAttribute('aria-label', T['qr enlace'])
  const manual = h('p', { className: 'sheet-text', textContent: T['qr copiar a mano'], hidden: true })
  let timer: ReturnType<typeof setTimeout> | undefined

  const reset = () => {
    clearTimeout(timer)
    copy.textContent = T['qr copiar']
    link.hidden = manual.hidden = true
  }
  const sheet = createSheet({
    title: T['qr título'],
    content: [
      canvas,
      h('p', { className: 'sheet-text', textContent: T['qr escanear'] }),
      h('p', { className: 'sheet-text sheet-note', textContent: T['qr aviso'] }),
      link,
      manual,
      h('div', { className: 'sheet-actions sheet-actions-row' }, copy, close),
    ],
    onClose: () => {
      clearTimeout(timer)
      onClose?.()
    },
  })

  const byHand = (text: string) => {
    link.value = text
    link.hidden = manual.hidden = false
    link.select()
  }
  // Dentro del toque: iOS solo deja escribir en el portapapeles así.
  copy.onclick = () => {
    const text = url()
    if (!navigator.clipboard?.writeText) return byHand(text)
    navigator.clipboard.writeText(text).then(
      () => {
        if (!sheet.isOpen) return
        link.hidden = manual.hidden = true
        copy.textContent = T['qr copiado']
        clearTimeout(timer)
        timer = setTimeout(() => (copy.textContent = T['qr copiar']), COPIED_MS)
      },
      () => {
        if (sheet.isOpen) byHand(text)
      },
    )
  }
  close.onclick = () => sheet.close()

  return {
    el: sheet.el,
    open() {
      // Limpia al abrir y no al cerrar: mientras baja, se ve como estaba.
      if (!sheet.isOpen) reset()
      drawQr(canvas, url())
      sheet.open()
    },
    close: sheet.close,
    get isOpen() {
      return sheet.isOpen
    },
  }
}
