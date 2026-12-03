// Página de la comprobación de relés (scripts/relays/check.mjs la abre en dos navegadores aislados).
// Cada lado se une con el mismo código que usa la web (joinHouse: misma contraseña, mismo saludo, misma
// conexión solo de red local), pero con un único relé y sin vía de reserva. El relé sirve si los dos
// lados reciben el saludo del otro: eso solo pasa si la señalización por ese relé ha funcionado y la
// conexión directa entre los dos se ha abierto.
import { joinRoom } from 'trystero'
import { joinHouse, type Role } from '../../src/link'

type Probe = (url: string, code: string, role: Role, timeoutMs: number) => Promise<number>

declare global {
  interface Window {
    probe: Probe
  }
}

window.probe = (url, code, role, timeoutMs) =>
  new Promise((resolve, reject) => {
    const t0 = performance.now()
    const only: typeof joinRoom = (config, roomId) =>
      joinRoom({ ...config, relayConfig: { urls: [url], warnOnRelayFailure: false } }, roomId)
    const link = joinHouse(code, role, only)
    const finish = (fn: () => void) => {
      clearTimeout(timer)
      // Se espera un poco antes de salir: así el otro lado también recibe nuestro saludo.
      setTimeout(() => void link.leave().finally(fn), 1500)
    }
    const timer = setTimeout(() => finish(() => reject(new Error('sin pareja'))), timeoutMs)
    link.onPeer((_peerId, other) => {
      if (other === role) return
      const ms = Math.round(performance.now() - t0)
      finish(() => resolve(ms))
    })
  })
