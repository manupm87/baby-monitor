// The relay check page (scripts/relays/check.mjs opens it in two isolated browsers).
// Each side joins with the same code the web app uses (joinHouse: same password, same hello, same LAN-only
// connection), but through a single relay (or tracker) and without the other route. It works if both sides
// receive the other's hello: that only happens if signalling through it worked and the direct connection
// between the two has opened.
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
    // As in the web app: over the trackers, the camera is passive (it only answers) and the viewer looks for it.
    const only: Join = (config, roomId) =>
      kind === 'nostr'
        ? joinRoom({ ...config, relayConfig: { urls: [url], warnOnRelayFailure: false } }, roomId)
        : joinTorrent({ ...config, relayConfig: { urls: [url], warnOnRelayFailure: false }, passive: role === 'camera' }, roomId)
    const link = joinHouse(code, role, only, null)
    const finish = (fn: () => void) => {
      clearTimeout(timer)
      // Wait a little before leaving: that way the other side also receives our hello.
      setTimeout(() => void link.leave().finally(fn), 1500)
    }
    const timer = setTimeout(() => finish(() => reject(new Error('no peer'))), timeoutMs)
    link.onPeer((_peerId, other) => {
      if (other === role) return
      const ms = Math.round(performance.now() - t0)
      finish(() => resolve(ms))
    })
  })
