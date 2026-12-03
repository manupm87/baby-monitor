// Página de la comprobación de relés (scripts/relays/check.mjs la abre en dos navegadores aislados).
// Cada lado se une con el mismo código que usa la web (joinHouse: misma contraseña, mismo saludo, misma
// conexión solo de red local), pero por un único relé (o rastreador) y sin la otra vía. Sirve si los dos
// lados reciben el saludo del otro: eso solo pasa si la señalización por ahí ha funcionado y la
// conexión directa entre los dos se ha abierto.
import { joinRoom } from 'trystero'
import { joinRoom as joinTorrent } from '@trystero-p2p/torrent'
import { joinHouse, type Join, type Role } from '../../src/link'

type Kind = 'nostr' | 'torrent'
type Probe = (kind: Kind, url: string, code: string, role: Role, timeoutMs: number) => Promise<number>

declare global {
  interface Window {
    probe: Probe
  }
}

window.probe = (kind, url, code, role, timeoutMs) =>
  new Promise((resolve, reject) => {
    const t0 = performance.now()
    // Como en la web: por los rastreadores, la cámara es pasiva (solo responde) y el espectador la busca.
    const only: Join = (config, roomId) =>
      kind === 'nostr'
        ? joinRoom({ ...config, relayConfig: { urls: [url], warnOnRelayFailure: false } }, roomId)
        : joinTorrent({ ...config, relayConfig: { urls: [url], warnOnRelayFailure: false }, passive: role === 'camera' }, roomId)
    const link = joinHouse(code, role, only, null)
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
