import { drawQr } from '../qr'
import { h } from '../screen'
import { T } from '../texts'
import { createSheet, type Sheet } from './sheet'

export const COPIED_MS = 2500

// The sheet for adding another device: the QR code and, to send it to a computer or in a message, the same
// link to copy. `url` is called on opening and on copying (always the current link).
export function createQrSheet({ url, onClose }: { url: () => string; onClose?: () => void }): Sheet {
  const canvas = h('canvas', { className: 'qr-card' })
  const copy = h('button', { type: 'button', className: 'btn', textContent: T['qr copy'] })
  const close = h('button', { type: 'button', className: 'btn', textContent: T['close'] })
  // If the browser doesn't allow copying, the link is shown so it can be copied by hand.
  const link = h('input', { type: 'text', className: 'qr-link', readOnly: true, hidden: true })
  link.setAttribute('aria-label', T['qr link'])
  const manual = h('p', { className: 'sheet-text', textContent: T['qr copy manually'], hidden: true })
  let timer: ReturnType<typeof setTimeout> | undefined

  const reset = () => {
    clearTimeout(timer)
    copy.textContent = T['qr copy']
    link.hidden = manual.hidden = true
  }
  const sheet = createSheet({
    title: T['qr title'],
    content: [
      canvas,
      h('p', { className: 'sheet-text', textContent: T['qr scan'] }),
      h('p', { className: 'sheet-text sheet-note', textContent: T['qr warning'] }),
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
  // Inside the tap: iOS only allows writing to the clipboard that way.
  copy.onclick = () => {
    const text = url()
    if (!navigator.clipboard?.writeText) return byHand(text)
    navigator.clipboard.writeText(text).then(
      () => {
        if (!sheet.isOpen) return
        link.hidden = manual.hidden = true
        copy.textContent = T['qr copied']
        clearTimeout(timer)
        timer = setTimeout(() => (copy.textContent = T['qr copy']), COPIED_MS)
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
      // Clears on opening, not on closing: while it slides down, it looks as it was.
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
