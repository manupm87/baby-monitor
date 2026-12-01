import { joinRoom } from 'trystero'

export type Role = 'camera' | 'viewer'
export type Beat = { captureOk: boolean; viewers: number }
export const APP_ID = 'bm-casa-v1'
// Sin STUN ni TURN: el vídeo solo puede ir por la red local.
export const RTC_CONFIG: RTCConfiguration = { iceServers: [] }

export interface Link {
  onPeer(h: (peerId: string, role: Role) => void): void
  onPeerGone(h: (peerId: string) => void): void
  onStream(h: (stream: MediaStream, peerId: string) => void): void
  onBeat(h: (beat: Beat, peerId: string) => void): void
  onError(h: (code: string) => void): void
  sendStream(stream: MediaStream, peerId: string): Promise<void>
  replaceTrack(oldTrack: MediaStreamTrack, newTrack: MediaStreamTrack): Promise<void>
  sendBeat(beat: Beat): void
  connections(): RTCPeerConnection[]
  leave(): Promise<void>
}

type Hello = { role: Role }

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null

const toHello = (x: unknown): Hello | null =>
  isObject(x) && (x.role === 'camera' || x.role === 'viewer') ? { role: x.role } : null

const toBeat = (x: unknown): Beat | null =>
  isObject(x) && typeof x.captureOk === 'boolean' && Number.isInteger(x.viewers) && (x.viewers as number) >= 0
    ? { captureOk: x.captureOk, viewers: x.viewers as number }
    : null

export function joinHouse(code: string, role: Role, join: typeof joinRoom = joinRoom): Link {
  // Sin turnConfig: si estuviera, Trystero añadiría sus servidores STUN.
  const room = join({ appId: APP_ID, password: code, rtcConfig: RTC_CONFIG }, code)
  const hello = room.makeAction<Hello>('hola')
  const beat = room.makeAction<Beat>('latido')

  room.onPeerJoin(({ peerId }) => void hello.send({ role }, { target: peerId }).catch(() => {}))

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
    connections: () =>
      Object.values(room.getPeers())
        .map((p) => p.connection)
        .filter((c): c is RTCPeerConnection => c !== null),
    leave: () => room.leave(),
  }
}
