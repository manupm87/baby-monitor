import { forgetCode, generateCode, saveCode, shareUrl, type CodeStore } from '../house'
import { drawQr } from '../qr'
import { h, type SetupDeps } from '../screen'
import { T } from '../texts'
import { icon, type IconName } from '../ui/icons'
import { createSheet, type Sheet } from '../ui/sheet'

// localStorage puede lanzar (Safari privado, almacenamiento bloqueado): entonces el código
// solo vive en memoria durante esta sesión.
function persist(action: (store: CodeStore) => void): void {
  try {
    action(localStorage)
  } catch {
    /* sin almacenamiento: seguimos con el código en memoria */
  }
}

// Tarjeta grande de modo: un solo botón cuyo nombre accesible es solo el rótulo corto; la descripción
// va aparte, como descripción accesible.
function modeCard(id: string, label: string, description: string, glyph: IconName, accent: boolean): HTMLButtonElement {
  const titleId = `${id}-title`
  const descId = `${id}-desc`
  const card = h(
    'button',
    { type: 'button', className: accent ? 'mode mode-accent' : 'mode' },
    h('span', { className: 'mode-icon' }, icon(glyph)),
    h(
      'span',
      { className: 'mode-text' },
      h('span', { className: 'mode-title', id: titleId, textContent: label }),
      h('span', { className: 'mode-desc', id: descId, textContent: description }),
    ),
    icon('chevron'),
  )
  card.setAttribute('aria-labelledby', titleId)
  card.setAttribute('aria-describedby', descId)
  return card
}

// Inicio: "Ver" y "Cámara" siempre, en ese orden. Sin código, "Cámara" crea uno sin preguntar y "Ver"
// explica cómo vincular este dispositivo. Con código, además el QR y "Desvincular" al pie.
// La tarjeta de acento es la que toca usar: "Ver" si el dispositivo está vinculado, "Cámara" si no.
export function mountSetup(root: HTMLElement, { code, go, firstCamera, forget }: SetupDeps): () => void {
  const mark = h('div', { className: 'mark' })
  mark.setAttribute('aria-hidden', 'true')
  const brand = h(
    'header',
    { className: 'brand' },
    mark,
    h('h1', { className: 'brand-title', textContent: T['título'] }),
    h('p', { className: 'brand-tagline', textContent: T['inicio lema'] }),
  )
  const viewer = modeCard('setup-viewer', T['botón ver'], T['ver descripción'], 'eye', !!code)
  const camera = modeCard('setup-camera', T['botón cámara'], T['cámara descripción'], 'camera', !code)
  const unlinked = h('p', { className: 'notice notice-warn', textContent: T['inicio sin vincular'], hidden: true })
  unlinked.setAttribute('role', 'status')

  camera.onclick = () => {
    unlinked.hidden = true
    if (code) return go('camera')
    const fresh = generateCode()
    persist((store) => saveCode(store, fresh))
    firstCamera(fresh)
  }
  viewer.onclick = () => {
    if (code) go('viewer')
    else unlinked.hidden = false
  }

  const screen = h('div', { className: 'screen setup' }, brand, viewer, camera, unlinked)
  // Las hojas van al lado de la pantalla, no dentro: abiertas, la pantalla entera queda inerte.
  const sheets: Sheet[] = []

  if (code) {
    const qrCanvas = h('canvas', { className: 'qr-card' })
    const qrClose = h('button', { type: 'button', className: 'btn', textContent: T['cerrar'] })
    const qrSheet = createSheet({
      title: T['qr título'],
      content: [qrCanvas, h('p', { className: 'sheet-text', textContent: T['qr escanear'] }), h('div', { className: 'sheet-actions' }, qrClose)],
    })
    qrClose.onclick = () => qrSheet.close()

    const confirmUnlink = h('button', { type: 'button', className: 'btn btn-danger', textContent: T['botón desvincular'] })
    const cancelUnlink = h('button', { type: 'button', className: 'btn', textContent: T['cancelar'] })
    const unlinkSheet = createSheet({
      title: T['desvincular título'],
      content: [
        h('p', { className: 'sheet-text', textContent: T['desvincular confirmar'] }),
        h('div', { className: 'sheet-actions' }, confirmUnlink, cancelUnlink),
      ],
    })
    cancelUnlink.onclick = () => unlinkSheet.close()
    confirmUnlink.onclick = () => {
      unlinkSheet.close()
      persist(forgetCode)
      forget()
    }

    const share = h('button', { type: 'button', className: 'link' }, icon('plus'), T['botón qr'])
    const unlink = h('button', { type: 'button', className: 'link', textContent: T['botón desvincular'] })
    share.onclick = () => {
      drawQr(qrCanvas, shareUrl(location.href, code))
      qrSheet.open()
    }
    unlink.onclick = () => unlinkSheet.open()
    screen.append(h('footer', { className: 'setup-foot' }, share, unlink))
    sheets.push(qrSheet, unlinkSheet)
  }

  // Orden de entrada escalonada.
  ;[...screen.children].forEach((child, i) => (child as HTMLElement).style.setProperty('--i', String(i)))
  root.append(screen, ...sheets.map((sheet) => sheet.el))

  return () => {
    // Antes de quitarlas: cerradas, sueltan su escucha de Escape en el documento.
    for (const sheet of sheets) sheet.close()
    root.replaceChildren()
  }
}
