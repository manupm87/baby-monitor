import { forgetCode, generateCode, saveCode, shareUrl, type CodeStore } from '../house'
import { drawQr } from '../qr'
import { h, type SetupDeps } from '../screen'
import { T } from '../texts'

// localStorage puede lanzar (Safari privado, almacenamiento bloqueado): entonces el código
// solo vive en memoria durante esta sesión.
function persist(action: (store: CodeStore) => void): void {
  try {
    action(localStorage)
  } catch {
    /* sin almacenamiento: seguimos con el código en memoria */
  }
}

// Inicio: "Cámara" y "Ver" siempre. Sin código, "Cámara" crea uno sin preguntar y "Ver" explica
// cómo vincular este dispositivo. Con código, además el QR y "Desvincular este dispositivo".
export function mountSetup(root: HTMLElement, { code, go, firstCamera, forget }: SetupDeps): () => void {
  const title = h('h1', { textContent: T['título'] })
  const camera = h('button', { type: 'button', textContent: T['botón cámara'] })
  const viewer = h('button', { type: 'button', textContent: T['botón ver'] })
  const unlinked = h('p', { className: 'warn', textContent: T['inicio sin vincular'], hidden: true })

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
  root.append(title, camera, viewer, unlinked)

  if (code) {
    const share = h('button', { type: 'button', textContent: T['botón qr'] })
    const qr = h('canvas', { className: 'qr', hidden: true })
    const unlink = h('button', { type: 'button', className: 'secondary unlink', textContent: T['botón desvincular'] })
    share.onclick = () => {
      if (qr.hidden) drawQr(qr, shareUrl(location.href, code))
      qr.hidden = !qr.hidden
    }
    unlink.onclick = () => {
      if (!confirm(T['desvincular confirmar'])) return
      persist(forgetCode)
      forget()
    }
    root.append(share, qr, unlink)
  }

  return () => root.replaceChildren()
}
