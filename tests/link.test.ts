import { test, expect } from 'vitest'
import type { joinRoom } from 'trystero'
import { joinHouse } from '../src/link'

type Handler = (...args: any[]) => void
type Sent = { ns: string; data: unknown; target: unknown }

// Sala falsa escrita a mano: registra lo que recibe y deja disparar eventos.
const fakeRoom = (peers: Record<string, { connection: RTCPeerConnection | null }> = {}) => {
  const h: Record<string, Handler> = {}
  const listeners: Record<string, Handler[]> = {}
  const sent: Sent[] = []
  const streams: { stream: MediaStream; options: unknown }[] = []
  const seen: { config?: Record<string, unknown>; roomId?: string } = {}
  const room = {
    onPeerJoin: (f: Handler) => void (h.join = f),
    onPeerLeave: (f: Handler) => void (h.leave = f),
    onPeerStream: (f: Handler) => void (h.stream = f),
    onError: (f: Handler) => void (h.error = f),
    makeAction: (ns: string) => ({
      send: async (data: unknown, options?: { target?: unknown }) => void sent.push({ ns, data, target: options?.target }),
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
  return { join, h, sent, streams, seen, deliver }
}

const CODE = 'abcdefghjkmnpqrstuvw'

test('se une sin servidores ICE', () => {
  const f = fakeRoom()
  joinHouse(CODE, 'camera', f.join)
  const config = f.seen.config!
  expect(config.appId).toBe('bm-casa-v1')
  expect(config.password).toBe(CODE)
  expect(f.seen.roomId).toBe(CODE)
  expect(config.rtcConfig).toEqual({ iceServers: [] })
  expect('turnConfig' in config).toBe(false)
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
  f.deliver('latido', { captureOk: true, viewers: 2 }, 'cam')
  f.deliver('latido', { captureOk: 'sí' }, 'cam')
  expect(got).toEqual([[{ captureOk: true, viewers: 2 }, 'cam']])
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
