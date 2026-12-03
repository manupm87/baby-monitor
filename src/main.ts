// Lo primero: lo que le falta a Safari de iOS 16.4–17.3 para que Trystero funcione.
import './polyfills'
// Fuentes empaquetadas con la web (nada se carga de fuera): Fraunces para títulos, Figtree para el resto.
import '@fontsource-variable/fraunces'
import '@fontsource-variable/figtree'
import './style.css'
import { mountCamera } from './camera/screen'
import { codeFromHash, modeFromHash, resolveCode } from './house'
import type { ScreenName } from './screen'
import { mountSetup } from './setup/screen'
import { LANG, T } from './texts'
import { mountViewer } from './viewer/screen'

// El idioma elegido al cargar (texts.ts), también para el documento: lectores de pantalla y título de la pestaña.
document.documentElement.lang = LANG
document.title = T['título']

// localStorage puede lanzar (Safari privado, almacenamiento bloqueado): entonces vale el
// código del fragmento, si lo hay, y vive solo en memoria durante esta sesión.
function initialCode(hash: string): string | null {
  try {
    return resolveCode(hash, localStorage)
  } catch {
    return codeFromHash(hash)
  }
}

const root = document.getElementById('app')!
const hash = location.hash
let code = initialCode(hash)
// El enlace del QR (#casa=…&modo=ver) abre directamente el espectador. Solo con un código válido en
// el propio enlace: un código inválido se ignora como siempre, diga lo que diga `modo`.
const startOn: ScreenName = codeFromHash(hash) && modeFromHash(hash) === 'ver' ? 'viewer' : 'setup'
// El código no debe quedarse en la barra de direcciones ni en el historial.
history.replaceState(null, '', location.pathname)

let unmount = () => {}

// `firstRun` solo cuando "Cámara" acaba de crear el código en este dispositivo.
function show(to: ScreenName, firstRun = false): void {
  unmount()
  const current = code
  if (to === 'setup' || !current) unmount = mountSetup(root, { code: current, go, firstCamera, firstViewer, forget })
  else if (to === 'camera') unmount = mountCamera(root, { code: current, go, firstRun })
  else unmount = mountViewer(root, { code: current, go })
}

function go(to: ScreenName): void {
  show(to)
}

function firstCamera(fresh: string): void {
  code = fresh
  show('camera', true)
}

function firstViewer(pasted: string): void {
  code = pasted
  show('viewer')
}

function forget(): void {
  code = null
  show('setup')
}

show(startOn)
