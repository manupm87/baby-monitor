import { joinRoom, type Room } from 'trystero'
import { joinRoom as joinTorrent } from '@trystero-p2p/torrent'
import { lanPeerConnection } from './lan-connection'
import { RELAYS, TRACKERS } from './relays'

export type Role = 'camera' | 'viewer'
// night: la cámara tiene aplicado el modo noche (lo último que pidió un espectador y salió bien).
export type Beat = { captureOk: boolean; viewers: number; night: boolean }
// Súbelo (v3, v4…) cada vez que cambie el protocolo (mensajes, latidos) o lo que significa la alarma:
// así una página nueva y una antigua en caché nunca se encuentran. Sin datos personales.
export const APP_ID = 'bm-casa-v2'
// Sin STUN ni TURN. Además, la conexión es LanPeerConnection (src/lan-connection.ts): solo ofrece y
// acepta direcciones de la red local, y cierra una ruta que se ve que no lo es.
export const RTC_CONFIG: RTCConfiguration = { iceServers: [] }

let lanClass: { base: typeof RTCPeerConnection; lan: typeof RTCPeerConnection } | null = null
// Se crea al unirse (no al cargar el módulo): así las pruebas sin WebRTC pueden importar este archivo.
function lanRtc(): typeof RTCPeerConnection {
  const base = globalThis.RTCPeerConnection
  if (lanClass?.base !== base) lanClass = { base, lan: lanPeerConnection(base) }
  return lanClass.lan
}

export interface Link {
  onPeer(h: (peerId: string, role: Role) => void): void
  onPeerGone(h: (peerId: string) => void): void
  onStream(h: (stream: MediaStream, peerId: string) => void): void
  onBeat(h: (beat: Beat, peerId: string) => void): void
  onError(h: (code: string) => void): void
  sendStream(stream: MediaStream, peerId: string): Promise<void>
  replaceTrack(oldTrack: MediaStreamTrack, newTrack: MediaStreamTrack): Promise<void>
  sendBeat(beat: Beat): void
  sendNight(on: boolean): void
  onNight(h: (on: boolean, peerId: string) => void): void
  connections(): RTCPeerConnection[]
  leave(): Promise<void>
}

// id: el de esta página (uno por joinHouse). Así se reconoce al mismo dispositivo si llega por las dos
// vías. Una página antigua saluda sin id: entonces cuenta su peerId.
type Hello = { role: Role; id?: string }
type Night = { on: boolean }

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null

const toHello = (x: unknown): Hello | null => {
  if (!isObject(x) || (x.role !== 'camera' && x.role !== 'viewer')) return null
  return typeof x.id === 'string' && x.id.length > 0 && x.id.length <= 64 ? { role: x.role, id: x.id } : { role: x.role }
}

// `night` solo vale true si es true; cualquier otra cosa (o nada) es false, y el latido se queda:
// rechazarlo por `night` daría una falsa alarma a los 8 s.
const toBeat = (x: unknown): Beat | null =>
  isObject(x) && typeof x.captureOk === 'boolean' && Number.isInteger(x.viewers) && (x.viewers as number) >= 0
    ? { captureOk: x.captureOk, viewers: x.viewers as number, night: x.night === true }
    : null

const toNight = (x: unknown): Night | null => (isObject(x) && typeof x.on === 'boolean' ? { on: x.on } : null)

const pageId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('')

// Si el saludo a un par falla, se repite una vez pasado este tiempo (si el par sigue en la sala).
export const HELLO_RETRY_MS = 3000
// El espectador: si en este tiempo no aparece la cámara por la vía en la que está, prueba la otra.
// Por Nostr, la cámara aparece en 0,3–2,5 s en un ordenador (comprobación de relés). En un móvil no está
// medido: 20 s, para que cambiar de vía no corte un emparejamiento lento que iba a salir bien.
export const SWITCH_AFTER_MS = 20_000

export type Join = typeof joinRoom
type RouteName = 'principal' | 'reserva'
// Una vía abierta: su sala de Trystero y cómo enviar por ella a todos.
type Route = {
  name: RouteName
  room: Room
  closed: boolean
  sendBeat: (b: Beat) => void
  sendNight: (on: boolean) => void
}

// Dos vías para encontrarse, con la misma sala, la misma contraseña y la misma conexión solo de red local:
// - principal: relés Nostr (src/relays.ts);
// - reserva: rastreadores de WebTorrent (`fallback`; null, sin reserva).
// La cámara está en las dos desde el principio; en la de reserva, pasiva: no anuncia ni prepara ofertas,
// solo responde a quien la busca (un mensaje cada 2 minutos por rastreador para seguir en la lista).
// El espectador está en una sola a la vez: empieza por la principal y, si en SWITCH_AFTER_MS no aparece la
// cámara (o no llega a ningún relé), sale de ella y prueba la otra, y así hasta encontrarla.
// Si aun así el mismo dispositivo llega por las dos (el saludo lleva el id de su página), solo cuenta la
// primera conexión; la otra espera, sin vídeo, a que la primera caiga.
export function joinHouse(code: string, role: Role, join: Join = joinRoom, fallback: Join | null = joinTorrent): Link {
  const id = pageId()
  const peerHandlers: ((peerId: string, role: Role) => void)[] = []
  const goneHandlers: ((peerId: string) => void)[] = []
  const streamHandlers: ((stream: MediaStream, peerId: string) => void)[] = []
  const beatHandlers: ((beat: Beat, peerId: string) => void)[] = []
  const nightHandlers: ((on: boolean, peerId: string) => void)[] = []
  const errorHandlers: ((code: string) => void)[] = []

  // Pares que han saludado. waiting: el mismo dispositivo ya está por otra conexión.
  type Peer = { route: Route; id: string; role: Role; waiting: boolean }
  const peers = new Map<string, Peer>()
  const routes: Route[] = []
  const failed = new Set<RouteName>() // vías que no han llegado a ningún relé
  const retries = new Set<ReturnType<typeof setTimeout>>()
  let searchTimer: ReturnType<typeof setTimeout> | undefined
  let left = false

  const isWaiting = (peerId: string) => peers.get(peerId)?.waiting === true

  // Sin turnConfig: si estuviera, Trystero añadiría sus servidores STUN.
  // identity 'none': sin la clave de usuario que Trystero guarda por defecto en IndexedDB
  // (`trystero_identity_v1`, la misma cada noche). Va en memoria, nueva en cada página; no la usamos
  // (el mismo dispositivo se reconoce por el id del saludo).
  const configFor = (name: RouteName) => ({
    appId: APP_ID,
    identity: 'none' as const,
    password: code,
    rtcConfig: RTC_CONFIG,
    rtcPolyfill: lanRtc(),
    relayConfig: { urls: [...(name === 'principal' ? RELAYS : TRACKERS)] },
    ...(name === 'reserva' && role === 'camera' ? { passive: true } : {}),
  })

  function open(name: RouteName): Route {
    const room = (name === 'principal' ? join : fallback!)(configFor(name), code)
    const hello = room.makeAction<Hello>('hola')
    const beat = room.makeAction<Beat>('latido')
    const night = room.makeAction<Night>('noche')
    const route: Route = {
      name,
      room,
      closed: false,
      sendBeat: (b: Beat) => void beat.send(b).catch(() => {}),
      sendNight: (on: boolean) => void night.send({ on }).catch(() => {}),
    }
    routes.push(route)
    const live = () => !left && !route.closed

    // Sin saludo, el otro no sabe nuestro rol y se queda en "Buscando…": un fallo se avisa y se repite una vez.
    const greet = (peerId: string, retry: boolean) =>
      void hello.send({ role, id }, { target: peerId }).catch((err: unknown) => {
        console.warn('No se pudo saludar al par', peerId, err)
        if (!retry || !live()) return
        const timer = setTimeout(() => {
          retries.delete(timer)
          if (live() && peerId in room.getPeers()) greet(peerId, false)
        }, HELLO_RETRY_MS)
        retries.add(timer)
      })
    room.onPeerJoin(({ peerId }) => {
      if (live()) greet(peerId, true)
    })

    hello.onMessage((data: unknown, { peerId }) => {
      const msg = toHello(data)
      if (!msg || !live()) return
      // Otro saludo del mismo par: se avisa otra vez, como siempre (salvo si espera).
      const known = peers.get(peerId)
      if (known) {
        if (known.waiting) return
        known.role = msg.role
        peerHandlers.forEach((h) => h(peerId, msg.role))
        if (msg.role === 'camera') stopSearch()
        return
      }
      const device = msg.id ?? peerId
      const waiting = [...peers.entries()].some(([other, p]) => other !== peerId && p.id === device && !p.waiting)
      peers.set(peerId, { route, id: device, role: msg.role, waiting })
      if (waiting) return
      peerHandlers.forEach((h) => h(peerId, msg.role))
      if (msg.role === 'camera') stopSearch()
    })
    room.onPeerLeave(({ peerId }) => {
      if (live()) gone(peerId)
    })
    room.onPeerStream((stream, { peerId }) => {
      if (live() && !isWaiting(peerId)) streamHandlers.forEach((h) => h(stream, peerId))
    })
    beat.onMessage((data: unknown, { peerId }) => {
      const msg = toBeat(data)
      if (msg && live() && !isWaiting(peerId)) beatHandlers.forEach((h) => h(msg, peerId))
    })
    night.onMessage((data: unknown, { peerId }) => {
      const msg = toNight(data)
      if (msg && live() && !isWaiting(peerId)) nightHandlers.forEach((h) => h(msg.on, peerId))
    })
    room.onError(({ code: err }) => {
      if (!live()) return
      if (err !== 'relay-failed') return errorHandlers.forEach((h) => h(err))
      const otherFailed = failed.has(name === 'principal' ? 'reserva' : 'principal')
      failed.add(name)
      // El aviso solo si no queda ninguna vía por la que emparejar.
      if (failed.size === (fallback ? 2 : 1)) errorHandlers.forEach((h) => h(err))
      // A la otra, al momento; si la otra también falló, al plazo de siempre (sin saltar sin parar).
      if (searching() && !otherFailed) switchRoute()
    })
    return route
  }

  // Un par se va: se avisa (si contaba) y, si el mismo dispositivo esperaba por otra conexión, pasa a contar.
  function gone(peerId: string) {
    const peer = peers.get(peerId)
    peers.delete(peerId)
    if (peer?.waiting) return
    goneHandlers.forEach((h) => h(peerId))
    if (!peer) return
    const next = [...peers.entries()].find(([, p]) => p.id === peer.id && p.waiting)
    if (next) {
      const [nextId, p] = next
      p.waiting = false
      peerHandlers.forEach((h) => h(nextId, p.role))
    }
    // Solo si se ha ido una cámara empieza a contar el plazo para probar la otra vía.
    if (peer.role === 'camera') startSearch()
  }

  // Solo el espectador busca, y solo si hay otra vía y ninguna cámara.
  const searching = () =>
    !left && role === 'viewer' && fallback !== null && ![...peers.values()].some((p) => p.role === 'camera' && !p.waiting)

  function stopSearch() {
    clearTimeout(searchTimer)
    searchTimer = undefined
  }

  function startSearch() {
    stopSearch()
    if (searching()) searchTimer = setTimeout(switchRoute, SWITCH_AFTER_MS)
  }

  // El espectador deja la vía en la que está (los pares que tenía en ella se dan por idos) y entra en la otra.
  function switchRoute() {
    stopSearch()
    const current = routes.pop()
    if (!current || !searching()) {
      if (current) routes.push(current)
      return
    }
    current.closed = true
    for (const [peerId, p] of [...peers]) {
      if (p.route !== current) continue
      peers.delete(peerId)
      if (!p.waiting) goneHandlers.forEach((h) => h(peerId))
    }
    void current.room.leave().catch((err: unknown) => console.warn('No se pudo salir de la sala', err))
    open(current.name === 'principal' ? 'reserva' : 'principal')
    startSearch()
  }

  open('principal')
  if (fallback && role === 'camera') open('reserva')
  startSearch()

  const routeOf = (peerId: string) =>
    peers.get(peerId)?.route ?? routes.find((r) => peerId in r.room.getPeers()) ?? routes[0]!

  return {
    onPeer: (h) => void peerHandlers.push(h),
    onPeerGone: (h) => void goneHandlers.push(h),
    onStream: (h) => void streamHandlers.push(h),
    onBeat: (h) => void beatHandlers.push(h),
    onError: (h) => void errorHandlers.push(h),
    sendStream: (stream, peerId) => routeOf(peerId).room.addStream(stream, { target: peerId }),
    replaceTrack: async (oldTrack, newTrack) => {
      await Promise.all(routes.map((r) => r.room.replaceTrack(oldTrack, newTrack)))
    },
    sendBeat: (b) => routes.forEach((r) => r.sendBeat(b)),
    sendNight: (on) => routes.forEach((r) => r.sendNight(on)),
    onNight: (h) => void nightHandlers.push(h),
    connections: () =>
      routes.flatMap((r) =>
        Object.values(r.room.getPeers())
          .map((p) => p.connection)
          .filter((c): c is RTCPeerConnection => c !== null),
      ),
    leave: async () => {
      left = true
      stopSearch()
      retries.forEach(clearTimeout)
      retries.clear()
      const all = routes.splice(0)
      all.forEach((r) => (r.closed = true))
      await Promise.all(all.map((r) => r.room.leave()))
    },
  }
}
