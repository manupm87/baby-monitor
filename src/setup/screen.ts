import qrcode from 'qrcode-generator'
import { forgetCode, generateCode, saveCode, shareUrl, type CodeStore } from '../house'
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

function drawQr(canvas: HTMLCanvasElement, text: string): void {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const quiet = 4 // margen blanco que piden los lectores de QR, en módulos
  const cell = 6
  const modules = qr.getModuleCount()
  canvas.width = canvas.height = (modules + quiet * 2) * cell
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#000'
  for (let row = 0; row < modules; row++)
    for (let col = 0; col < modules; col++)
      if (qr.isDark(row, col)) ctx.fillRect((col + quiet) * cell, (row + quiet) * cell, cell, cell)
}

export function mountSetup(root: HTMLElement, { code, setCode, go }: SetupDeps): () => void {
  const title = h('h1', { textContent: T['título'] })
  const unmount = () => root.replaceChildren()

  if (!code) {
    const create = h('button', { type: 'button', textContent: T['botón crear'] })
    create.onclick = () => {
      const fresh = generateCode()
      persist((store) => saveCode(store, fresh))
      setCode(fresh)
    }
    root.append(title, h('p', { textContent: T['inicio sin código'] }), create, h('p', { textContent: T['inicio ayuda'] }))
    return unmount
  }

  const camera = h('button', { type: 'button', textContent: T['botón cámara'] })
  const viewer = h('button', { type: 'button', textContent: T['botón ver'] })
  const share = h('button', { type: 'button', textContent: T['botón qr'] })
  const forget = h('button', { type: 'button', className: 'secondary', textContent: T['botón olvidar'] })
  const qr = h('canvas', { className: 'qr', hidden: true })

  camera.onclick = () => go('camera')
  viewer.onclick = () => go('viewer')
  share.onclick = () => {
    if (qr.hidden) drawQr(qr, shareUrl(location.href, code))
    qr.hidden = !qr.hidden
  }
  forget.onclick = () => {
    if (!confirm(T['olvidar confirmar'])) return
    persist(forgetCode)
    setCode(null)
  }

  root.append(title, camera, viewer, share, qr, forget)
  return unmount
}
