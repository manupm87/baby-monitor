import { test, expect, vi, beforeAll, afterAll } from 'vitest'
import type { joinRoom } from 'trystero'
import { HELLO_RETRY_MS, joinHouse } from '../src/link'
import { MIN_HEALTHY, RELAYS } from '../src/relays'

// Node no tiene WebRTC: una RTCPeerConnection mínima, con los accesores que envuelve LanPeerConnection.
class FakeRTCPeerConnection extends EventTarget {
  get localDescription() {
    return null
  }
  get currentLocalDescription() {
    return null
  }
  get pendingLocalDescription() {
    return null
  }
  set onicecandidate(_h: unknown) {}
}
beforeAll(() => vi.stubGlobal('RTCPeerConnection', FakeRTCPeerConnection))
afterAll(() => vi.unstubAllGlobals())

type Handler = (...args: any[]) => void
type Sent = { ns: string; data: unknown; target: unknown }

// Sala falsa escrita a mano: registra lo que recibe y deja disparar eventos.
const fakeRoom = (peers: Record<string, { connection: RTCPeerConnection | null }> = {}) => {
  const h: Record<string, Handler> = {}
  const listeners: Record<string, Handler[]> = {}
  const sent: Sent[] = []
  const streams: { stream: MediaStream; options: unknown }[] = []
  const seen: { config?: Record<string, unknown>; roomId?: string } = {}
  const fail = { hola: 0 } // cuántos envíos de 'hola' fallan aún
  const room = {
    onPeerJoin: (f: Handler) => void (h.join = f),
    onPeerLeave: (f: Handler) => void (h.leave = f),
    onPeerStream: (f: Handler) => void (h.stream = f),
    onError: (f: Handler) => void (h.error = f),
    makeAction: (ns: string) => ({
      send: async (data: unknown, options?: { target?: unknown }) => {
        if (ns === 'hola' && fail.hola > 0) {
          fail.hola--
          throw new Error('sin canal')
        }
        sent.push({ ns, data, target: options?.target })
      },
      onMessage: (f: Handler) => void (listeners[ns] ??= []).push(f),
    }),
    addStream: async (stream: MediaStream, options: unknown) => void streams.push({ stream, options }),
    replaceTrack: async () => {},
    getPeers: () => peers,
    leave: async () => {},
  }
  const join = ((config: Record<string, unknown>, roomId: string) => {
    seen.config = config
    seen.roomId = roomId
    return room
  }) as unknown as typeof joinRoom
  const deliver = (ns: string, data: unknown, peerId: string) =>
    (listeners[ns] ?? []).forEach((f) => f(data, { peerId }))
  return { join, h, sent, streams, seen, deliver, fail, peers }
}

const CODE = 'abcdefghjkmnpqrstuvw'

test('se une sin servidores ICE', () => {
  const f = fakeRoom()
  joinHouse(CODE, 'camera', f.join)
  const config = f.seen.config!
  expect(config.appId).toBe('bm-casa-v2')
  expect(config.password).toBe(CODE)
  expect(f.seen.roomId).toBe(CODE)
  expect(config.rtcConfig).toEqual({ iceServers: [] })
  expect('turnConfig' in config).toBe(false)
})

test('se une con nuestra lista de relés, entera, y sigue sin servidores ICE', () => {
  const f = fakeRoom()
  joinHouse(CODE, 'viewer', f.join)
  const config = f.seen.config!
  expect(config.relayConfig).toEqual({ urls: [...RELAYS] })
  expect(RELAYS.length).toBeGreaterThanOrEqual(MIN_HEALTHY)
  for (const url of RELAYS) expect(url).toMatch(/^wss:\/\//)
  expect(config.rtcConfig).toEqual({ iceServers: [] })
  expect('turnConfig' in config).toBe(false)
})

test('Trystero crea las conexiones con la clase que solo usa la red local', () => {
  const f = fakeRoom()
  joinHouse(CODE, 'viewer', f.join)
  const Rtc = f.seen.config!.rtcPolyfill as typeof RTCPeerConnection
  expect(typeof Rtc).toBe('function')
  expect(Rtc).not.toBe(FakeRTCPeerConnection)
  const pc = new Rtc({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] })
  expect(pc).toBeInstanceOf(FakeRTCPeerConnection)
  // La misma clase en cada unión.
  const g = fakeRoom()
  joinHouse(CODE, 'camera', g.join)
  expect(g.seen.config!.rtcPolyfill).toBe(Rtc)
})

test('saluda con su rol a cada par que entra', () => {
  const f = fakeRoom()
  joinHouse(CODE, 'camera', f.join)
  f.h.join({ peerId: 'p1' })
  expect(f.sent).toContainEqual({ ns: 'hola', data: { role: 'camera' }, target: 'p1' })
})

test('onPeer se dispara con el rol del saludo recibido', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join)
  const got: [string, string][] = []
  link.onPeer((peerId, role) => got.push([peerId, role]))
  f.deliver('hola', { role: 'viewer' }, 'p1')
  f.deliver('hola', { role: 'x' }, 'p2')
  expect(got).toEqual([['p1', 'viewer']])
})

test('sendStream apunta solo a ese par', async () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join)
  const stream = {} as MediaStream
  await link.sendStream(stream, 'p1')
  expect(f.streams).toEqual([{ stream, options: { target: 'p1' } }])
})

test('los latidos llegan con el par que los envía', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'viewer', f.join)
  const got: unknown[] = []
  link.onBeat((beat, peerId) => got.push([beat, peerId]))
  f.deliver('latido', { captureOk: true, viewers: 2, night: true }, 'cam')
  f.deliver('latido', { captureOk: 'sí' }, 'cam')
  expect(got).toEqual([[{ captureOk: true, viewers: 2, night: true }, 'cam']])
})

test('un latido con `night` que no es true vale, con night false (rechazarlo daría una falsa alarma)', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'viewer', f.join)
  const got: unknown[] = []
  link.onBeat((beat) => got.push(beat))
  for (const night of [null, 'sí', 1, false]) f.deliver('latido', { captureOk: true, viewers: 1, night }, 'cam')
  expect(got).toEqual(Array(4).fill({ captureOk: true, viewers: 1, night: false }))
})

test('un latido sin `night` (página antigua en caché) vale, con night false', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'viewer', f.join)
  const got: unknown[] = []
  link.onBeat((beat) => got.push(beat))
  f.deliver('latido', { captureOk: true, viewers: 1 }, 'cam')
  expect(got).toEqual([{ captureOk: true, viewers: 1, night: false }])
})

test('sendBeat envía el latido con night', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join)
  link.sendBeat({ captureOk: true, viewers: 0, night: true })
  expect(f.sent).toContainEqual({ ns: 'latido', data: { captureOk: true, viewers: 0, night: true }, target: undefined })
})

test('sendNight pide el modo noche a todos los pares', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'viewer', f.join)
  link.sendNight(true)
  link.sendNight(false)
  expect(f.sent.filter((s) => s.ns === 'noche')).toEqual([
    { ns: 'noche', data: { on: true }, target: undefined },
    { ns: 'noche', data: { on: false }, target: undefined },
  ])
})

test('onNight valida lo que llega', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join)
  const got: unknown[] = []
  link.onNight((on, peerId) => got.push([on, peerId]))
  f.deliver('noche', { on: true }, 'v1')
  f.deliver('noche', { on: 'sí' }, 'v1')
  f.deliver('noche', null, 'v1')
  f.deliver('noche', { on: false }, 'v2')
  expect(got).toEqual([
    [true, 'v1'],
    [false, 'v2'],
  ])
})

test('onError entrega el código', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'viewer', f.join)
  const got: string[] = []
  link.onError((code) => got.push(code))
  f.h.error({ code: 'peer-connect-failed', message: 'x' })
  expect(got).toEqual(['peer-connect-failed'])
})

test('connections omite los pares sin conexión', () => {
  const pcA = {} as RTCPeerConnection
  const f = fakeRoom({ a: { connection: pcA }, b: { connection: null } })
  const link = joinHouse(CODE, 'viewer', f.join)
  expect(link.connections()).toEqual([pcA])
})

test('si el saludo falla, avisa en la consola y lo repite una vez a los 3 s si el par sigue', async () => {
  vi.useFakeTimers()
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const f = fakeRoom()
    f.fail.hola = 2
    joinHouse(CODE, 'camera', f.join)
    f.peers.p1 = { connection: null }
    f.h.join({ peerId: 'p1' })
    await vi.advanceTimersByTimeAsync(0)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(f.sent).toEqual([])
    await vi.advanceTimersByTimeAsync(HELLO_RETRY_MS)
    // El segundo intento también falla: se avisa, pero no hay un tercero.
    expect(warn).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(HELLO_RETRY_MS * 3)
    expect(f.sent).toEqual([])
    expect(warn).toHaveBeenCalledTimes(2)

    f.fail.hola = 1
    f.peers.p2 = { connection: null }
    f.h.join({ peerId: 'p2' })
    await vi.advanceTimersByTimeAsync(HELLO_RETRY_MS)
    expect(f.sent).toEqual([{ ns: 'hola', data: { role: 'camera' }, target: 'p2' }])
  } finally {
    warn.mockRestore()
    vi.useRealTimers()
  }
})

test('no repite el saludo a un par que se fue, ni tras leave()', async () => {
  vi.useFakeTimers()
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const f = fakeRoom()
    f.fail.hola = 1
    joinHouse(CODE, 'camera', f.join)
    f.peers.p1 = { connection: null }
    f.h.join({ peerId: 'p1' })
    await vi.advanceTimersByTimeAsync(0)
    delete f.peers.p1 // se fue
    await vi.advanceTimersByTimeAsync(HELLO_RETRY_MS)
    expect(f.sent).toEqual([])

    const g = fakeRoom()
    g.fail.hola = 1
    const link = joinHouse(CODE, 'camera', g.join)
    g.peers.p1 = { connection: null }
    g.h.join({ peerId: 'p1' })
    await vi.advanceTimersByTimeAsync(0)
    await link.leave()
    await vi.advanceTimersByTimeAsync(HELLO_RETRY_MS)
    expect(g.sent).toEqual([])
  } finally {
    warn.mockRestore()
    vi.useRealTimers()
  }
})
