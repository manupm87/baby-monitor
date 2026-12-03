import { joinRoom } from 'trystero'
import { lanPeerConnection } from './lan-connection'
import { RELAYS } from './relays'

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

type Hello = { role: Role }
type Night = { on: boolean }

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null

const toHello = (x: unknown): Hello | null =>
  isObject(x) && (x.role === 'camera' || x.role === 'viewer') ? { role: x.role } : null

// `night` solo vale true si es true; cualquier otra cosa (o nada) es false, y el latido se queda:
// rechazarlo por `night` daría una falsa alarma a los 8 s.
const toBeat = (x: unknown): Beat | null =>
  isObject(x) && typeof x.captureOk === 'boolean' && Number.isInteger(x.viewers) && (x.viewers as number) >= 0
    ? { captureOk: x.captureOk, viewers: x.viewers as number, night: x.night === true }
    : null

const toNight = (x: unknown): Night | null => (isObject(x) && typeof x.on === 'boolean' ? { on: x.on } : null)

// Si el saludo a un par falla, se repite una vez pasado este tiempo (si el par sigue en la sala).
export const HELLO_RETRY_MS = 3000

export function joinHouse(code: string, role: Role, join: typeof joinRoom = joinRoom): Link {
  // Sin turnConfig: si estuviera, Trystero añadiría sus servidores STUN. Relés: los nuestros (src/relays.ts).
  const room = join(
    { appId: APP_ID, password: code, rtcConfig: RTC_CONFIG, rtcPolyfill: lanRtc(), relayConfig: { urls: [...RELAYS] } },
    code,
  )
  const hello = room.makeAction<Hello>('hola')
  const beat = room.makeAction<Beat>('latido')
  const night = room.makeAction<Night>('noche')

  // Sin saludo, el otro no sabe nuestro rol y se queda en "Buscando…": un fallo se avisa y se repite una vez.
  let left = false
  const retries = new Set<ReturnType<typeof setTimeout>>()
  const greet = (peerId: string, retry: boolean) =>
    void hello.send({ role }, { target: peerId }).catch((err: unknown) => {
      console.warn('No se pudo saludar al par', peerId, err)
      if (!retry || left) return
      const timer = setTimeout(() => {
        retries.delete(timer)
        if (!left && peerId in room.getPeers()) greet(peerId, false)
      }, HELLO_RETRY_MS)
      retries.add(timer)
    })
  room.onPeerJoin(({ peerId }) => greet(peerId, true))

  return {
    onPeer: (h) =>
      void hello.onMessage((data: unknown, { peerId }) => {
        const msg = toHello(data)
        if (msg) h(peerId, msg.role)
      }),
    onPeerGone: (h) => void room.onPeerLeave(({ peerId }) => h(peerId)),
    onStream: (h) => void room.onPeerStream((stream, { peerId }) => h(stream, peerId)),
    onBeat: (h) =>
      void beat.onMessage((data: unknown, { peerId }) => {
        const msg = toBeat(data)
        if (msg) h(msg, peerId)
      }),
    onError: (h) => void room.onError(({ code }) => h(code)),
    sendStream: (stream, peerId) => room.addStream(stream, { target: peerId }),
    replaceTrack: (oldTrack, newTrack) => room.replaceTrack(oldTrack, newTrack),
    sendBeat: (b) => void beat.send(b).catch(() => {}),
    sendNight: (on) => void night.send({ on }).catch(() => {}),
    onNight: (h) =>
      void night.onMessage((data: unknown, { peerId }) => {
        const msg = toNight(data)
        if (msg) h(msg.on, peerId)
      }),
    connections: () =>
      Object.values(room.getPeers())
        .map((p) => p.connection)
        .filter((c): c is RTCPeerConnection => c !== null),
    leave: () => {
      left = true
      retries.forEach(clearTimeout)
      retries.clear()
      return room.leave()
    },
  }
}
