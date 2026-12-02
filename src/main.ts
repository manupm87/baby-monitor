// Lo primero: lo que le falta a Safari de iOS 16.4–17.3 para que Trystero funcione.
import './polyfills'
import './style.css'
import { mountCamera } from './camera/screen'
import { codeFromHash, resolveCode } from './house'
import type { ScreenName } from './screen'
import { mountSetup } from './setup/screen'
import { mountViewer } from './viewer/screen'

// localStorage puede lanzar (Safari privado, almacenamiento bloqueado): entonces vale el
// código del fragmento, si lo hay, y vive solo en memoria durante esta sesión.
function initialCode(): string | null {
  try {
    return resolveCode(location.hash, localStorage)
  } catch {
    return codeFromHash(location.hash)
  }
}

const root = document.getElementById('app')!
let code = initialCode()
// El código no debe quedarse en la barra de direcciones ni en el historial.
history.replaceState(null, '', location.pathname)

let unmount = () => {}

function go(to: ScreenName): void {
  unmount()
  if (to === 'setup' || !code) unmount = mountSetup(root, { code, setCode, go })
  else unmount = (to === 'camera' ? mountCamera : mountViewer)(root, { code, go })
}

function setCode(next: string | null): void {
  code = next
  go('setup')
}

go('setup')
