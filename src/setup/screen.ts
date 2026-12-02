import { codeFromText, forgetCode, generateCode, saveCode, shareUrl, type CodeStore } from '../house'
import { h, type SetupDeps } from '../screen'
import { T } from '../texts'
import { icon, type IconName } from '../ui/icons'
import { createQrSheet } from '../ui/qrsheet'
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

// La hoja de "Ver" en un dispositivo sin vincular: explica cómo vincularlo y deja pegar el enlace del QR
// (por si se lo han enviado). Con un enlace válido llama a `link` con su código; si no, avisa y se queda.
function createLinkSheet(link: (code: string) => void): Sheet {
  const field = h('input', { type: 'text', className: 'link-input', id: 'link-input', autocomplete: 'off', spellcheck: false })
  field.setAttribute('inputmode', 'url')
  field.setAttribute('autocapitalize', 'off')
  field.setAttribute('autocorrect', 'off')
  const label = h('label', { className: 'link-label', htmlFor: field.id, textContent: T['vincular pegar'] })
  const error = h('p', { className: 'link-error', textContent: T['vincular no vale'], hidden: true })
  error.id = 'link-error'
  error.setAttribute('role', 'alert')
  field.setAttribute('aria-describedby', error.id)
  const submit = h('button', { type: 'submit', className: 'btn btn-accent', textContent: T['vincular botón'] })
  const close = h('button', { type: 'button', className: 'btn', textContent: T['cerrar'] })
  const form = h('form', { className: 'link-form', noValidate: true }, label, field, error, h('div', { className: 'sheet-actions' }, submit, close))

  const sheet = createSheet({
    title: T['vincular título'],
    content: [h('p', { className: 'sheet-text', textContent: T['inicio sin vincular'] }), form],
  })
  field.addEventListener('input', () => {
    error.hidden = true
    field.removeAttribute('aria-invalid')
  })
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const code = codeFromText(field.value)
    if (!code) {
      error.hidden = false
      field.setAttribute('aria-invalid', 'true')
      return
    }
    sheet.close()
    link(code)
  })
  close.onclick = () => sheet.close()
  return {
    el: sheet.el,
    // Cada vez, limpia (al abrir y no al cerrar: mientras baja, se ve como estaba).
    open() {
      if (!sheet.isOpen) {
        field.value = ''
        error.hidden = true
        field.removeAttribute('aria-invalid')
      }
      sheet.open()
    },
    close: sheet.close,
    get isOpen() {
      return sheet.isOpen
    },
  }
}

// Inicio: "Ver" y "Cámara" siempre, en ese orden. Sin código, "Cámara" crea uno sin preguntar y "Ver"
// abre una hoja que explica cómo vincular este dispositivo y deja pegar el enlace. Con código, además el
// QR y "Desvincular" al pie.
// La tarjeta de acento es la que toca usar: "Ver" si el dispositivo está vinculado, "Cámara" si no.
export function mountSetup(root: HTMLElement, { code, go, firstCamera, firstViewer, forget }: SetupDeps): () => void {
  const mark = h('div', { className: 'mark' })
  mark.setAttribute('aria-hidden', 'true')
  const brand = h(
    'header',
    { className: 'brand' },
    mark,
    h('h1', { className: 'brand-title', textContent: T['título'] }),
    h('p', { className: 'brand-tagline', textContent: T['inicio lema'] }),
  )
  const viewer = modeCard('setup-viewer', T['botón ver'], T[code ? 'ver descripción' : 'ver descripción sin vincular'], 'eye', !!code)
  const camera = modeCard('setup-camera', T['botón cámara'], T['cámara descripción'], 'camera', !code)

  camera.onclick = () => {
    if (code) return go('camera')
    const fresh = generateCode()
    persist((store) => saveCode(store, fresh))
    firstCamera(fresh)
  }

  const screen = h('div', { className: 'screen setup' }, brand, viewer, camera)
  // Las hojas van al lado de la pantalla, no dentro: abiertas, la pantalla entera queda inerte.
  const sheets: Sheet[] = []

  if (code) viewer.onclick = () => go('viewer')
  else {
    const linkSheet = createLinkSheet((pasted) => {
      persist((store) => saveCode(store, pasted))
      firstViewer(pasted)
    })
    viewer.onclick = () => linkSheet.open()
    sheets.push(linkSheet)
  }

  if (code) {
    const qrSheet = createQrSheet({ url: () => shareUrl(location.href, code) })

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
    share.onclick = () => qrSheet.open()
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
