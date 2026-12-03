import { test, expect, vi, beforeAll, afterAll } from 'vitest'
import type { joinRoom } from 'trystero'
import { HELLO_RETRY_MS, SWITCH_AFTER_MS, joinHouse } from '../src/link'
import { MIN_HEALTHY, RELAYS, TRACKERS } from '../src/relays'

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
  // joins: cuántas veces se ha unido; left: si la última unión ya salió.
  const seen: { config?: Record<string, unknown>; roomId?: string; joins: number; left: boolean } = { joins: 0, left: false }
  const fail = { hola: 0 } // cuántos envíos de 'hola' fallan aún
  const replaced: unknown[] = []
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
    replaceTrack: async (oldTrack: unknown, newTrack: unknown) => void replaced.push([oldTrack, newTrack]),
    getPeers: () => peers,
    leave: async () => void (seen.left = true),
  }
  const join = ((config: Record<string, unknown>, roomId: string) => {
    // Cada unión empieza de cero, como una sala nueva de Trystero.
    for (const k of Object.keys(h)) delete h[k]
    for (const k of Object.keys(listeners)) delete listeners[k]
    seen.config = config
    seen.roomId = roomId
    seen.joins++
    seen.left = false
    return room
  }) as unknown as typeof joinRoom
  const deliver = (ns: string, data: unknown, peerId: string) =>
    (listeners[ns] ?? []).forEach((f) => f(data, { peerId }))
  return { join, h, sent, streams, seen, deliver, fail, peers, replaced }
}

const CODE = 'abcdefghjkmnpqrstuvw'

test('se une sin servidores ICE', () => {
  const f = fakeRoom()
  joinHouse(CODE, 'camera', f.join, null)
  const config = f.seen.config!
  expect(config.appId).toBe('bm-casa-v2')
  expect(config.password).toBe(CODE)
  expect(f.seen.roomId).toBe(CODE)
  expect(config.rtcConfig).toEqual({ iceServers: [] })
  expect('turnConfig' in config).toBe(false)
})

test('se une con nuestra lista de relés, entera, y sigue sin servidores ICE', () => {
  const f = fakeRoom()
  joinHouse(CODE, 'viewer', f.join, null)
  const config = f.seen.config!
  expect(config.relayConfig).toEqual({ urls: [...RELAYS] })
  expect(RELAYS.length).toBeGreaterThanOrEqual(MIN_HEALTHY)
  for (const url of RELAYS) expect(url).toMatch(/^wss:\/\//)
  expect(config.rtcConfig).toEqual({ iceServers: [] })
  expect('turnConfig' in config).toBe(false)
})

test('Trystero crea las conexiones con la clase que solo usa la red local', () => {
  const f = fakeRoom()
  joinHouse(CODE, 'viewer', f.join, null)
  const Rtc = f.seen.config!.rtcPolyfill as typeof RTCPeerConnection
  expect(typeof Rtc).toBe('function')
  expect(Rtc).not.toBe(FakeRTCPeerConnection)
  const pc = new Rtc({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] })
  expect(pc).toBeInstanceOf(FakeRTCPeerConnection)
  // La misma clase en cada unión.
  const g = fakeRoom()
  joinHouse(CODE, 'camera', g.join, null)
  expect(g.seen.config!.rtcPolyfill).toBe(Rtc)
})

test('saluda con su rol a cada par que entra', () => {
  const f = fakeRoom()
  joinHouse(CODE, 'camera', f.join, null)
  f.h.join({ peerId: 'p1' })
  expect(f.sent).toContainEqual({ ns: 'hola', data: { role: 'camera', id: expect.any(String) }, target: 'p1' })
})

test('onPeer se dispara con el rol del saludo recibido', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join, null)
  const got: [string, string][] = []
  link.onPeer((peerId, role) => got.push([peerId, role]))
  f.deliver('hola', { role: 'viewer' }, 'p1')
  f.deliver('hola', { role: 'x' }, 'p2')
  expect(got).toEqual([['p1', 'viewer']])
})

test('sendStream apunta solo a ese par', async () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join, null)
  const stream = {} as MediaStream
  await link.sendStream(stream, 'p1')
  expect(f.streams).toEqual([{ stream, options: { target: 'p1' } }])
})

test('los latidos llegan con el par que los envía', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'viewer', f.join, null)
  const got: unknown[] = []
  link.onBeat((beat, peerId) => got.push([beat, peerId]))
  f.deliver('latido', { captureOk: true, viewers: 2, night: true }, 'cam')
  f.deliver('latido', { captureOk: 'sí' }, 'cam')
  expect(got).toEqual([[{ captureOk: true, viewers: 2, night: true }, 'cam']])
})

test('un latido con `night` que no es true vale, con night false (rechazarlo daría una falsa alarma)', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'viewer', f.join, null)
  const got: unknown[] = []
  link.onBeat((beat) => got.push(beat))
  for (const night of [null, 'sí', 1, false]) f.deliver('latido', { captureOk: true, viewers: 1, night }, 'cam')
  expect(got).toEqual(Array(4).fill({ captureOk: true, viewers: 1, night: false }))
})

test('un latido sin `night` (página antigua en caché) vale, con night false', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'viewer', f.join, null)
  const got: unknown[] = []
  link.onBeat((beat) => got.push(beat))
  f.deliver('latido', { captureOk: true, viewers: 1 }, 'cam')
  expect(got).toEqual([{ captureOk: true, viewers: 1, night: false }])
})

test('sendBeat envía el latido con night', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join, null)
  link.sendBeat({ captureOk: true, viewers: 0, night: true })
  expect(f.sent).toContainEqual({ ns: 'latido', data: { captureOk: true, viewers: 0, night: true }, target: undefined })
})

test('sendNight pide el modo noche a todos los pares', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'viewer', f.join, null)
  link.sendNight(true)
  link.sendNight(false)
  expect(f.sent.filter((s) => s.ns === 'noche')).toEqual([
    { ns: 'noche', data: { on: true }, target: undefined },
    { ns: 'noche', data: { on: false }, target: undefined },
  ])
})

test('onNight valida lo que llega', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join, null)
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
  const link = joinHouse(CODE, 'viewer', f.join, null)
  const got: string[] = []
  link.onError((code) => got.push(code))
  f.h.error({ code: 'peer-connect-failed', message: 'x' })
  expect(got).toEqual(['peer-connect-failed'])
})

test('connections omite los pares sin conexión', () => {
  const pcA = {} as RTCPeerConnection
  const f = fakeRoom({ a: { connection: pcA }, b: { connection: null } })
  const link = joinHouse(CODE, 'viewer', f.join, null)
  expect(link.connections()).toEqual([pcA])
})

test('si el saludo falla, avisa en la consola y lo repite una vez a los 3 s si el par sigue', async () => {
  vi.useFakeTimers()
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const f = fakeRoom()
    f.fail.hola = 2
    joinHouse(CODE, 'camera', f.join, null)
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
    expect(f.sent).toEqual([{ ns: 'hola', data: { role: 'camera', id: expect.any(String) }, target: 'p2' }])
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
    joinHouse(CODE, 'camera', f.join, null)
    f.peers.p1 = { connection: null }
    f.h.join({ peerId: 'p1' })
    await vi.advanceTimersByTimeAsync(0)
    delete f.peers.p1 // se fue
    await vi.advanceTimersByTimeAsync(HELLO_RETRY_MS)
    expect(f.sent).toEqual([])

    const g = fakeRoom()
    g.fail.hola = 1
    const link = joinHouse(CODE, 'camera', g.join, null)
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

// --- Vía de reserva (BitTorrent) ---
// f: la vía principal (Nostr); g: la de reserva (rastreadores de BitTorrent).

test('la cámara abre las dos vías desde el principio; la de reserva, pasiva y con la misma configuración segura', () => {
  const f = fakeRoom()
  const g = fakeRoom()
  joinHouse(CODE, 'camera', f.join, g.join)
  expect(f.seen.joins).toBe(1)
  expect(g.seen.joins).toBe(1)
  const main = f.seen.config!
  const spare = g.seen.config!
  expect(main.passive).toBeUndefined()
  expect(spare.passive).toBe(true)
  expect(spare.relayConfig).toEqual({ urls: [...TRACKERS] })
  for (const config of [main, spare]) {
    expect(config.appId).toBe('bm-casa-v2')
    expect(config.password).toBe(CODE)
    expect(config.rtcConfig).toEqual({ iceServers: [] })
    expect('turnConfig' in config).toBe(false)
  }
  expect(spare.rtcPolyfill).toBe(main.rtcPolyfill)
  expect(g.seen.roomId).toBe(CODE)
})

test('el espectador empieza solo por la vía principal', () => {
  const f = fakeRoom()
  const g = fakeRoom()
  joinHouse(CODE, 'viewer', f.join, g.join)
  expect(f.seen.joins).toBe(1)
  expect(g.seen.joins).toBe(0)
})

test('sin cámara en una vía, el espectador pasa a la otra (activo) y después vuelve, sin estar nunca en las dos', async () => {
  vi.useFakeTimers()
  try {
    const f = fakeRoom()
    const g = fakeRoom()
    const link = joinHouse(CODE, 'viewer', f.join, g.join)
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS - 1)
    expect(g.seen.joins).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(f.seen.left).toBe(true)
    expect(g.seen.joins).toBe(1)
    expect(g.seen.left).toBe(false)
    expect(g.seen.config!.passive).toBeUndefined()
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS)
    expect(g.seen.left).toBe(true)
    expect(f.seen.joins).toBe(2)
    expect(f.seen.left).toBe(false)
    await link.leave()
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS * 3)
    expect(f.seen.joins).toBe(2)
    expect(g.seen.joins).toBe(1)
  } finally {
    vi.useRealTimers()
  }
})

test('si la cámara saluda a tiempo, el espectador no cambia de vía', async () => {
  vi.useFakeTimers()
  try {
    const f = fakeRoom()
    const g = fakeRoom()
    const link = joinHouse(CODE, 'viewer', f.join, g.join)
    const got: string[] = []
    link.onPeer((peerId) => got.push(peerId))
    f.deliver('hola', { role: 'camera', id: 'cam' }, 'c1')
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS * 3)
    expect(got).toEqual(['c1'])
    expect(g.seen.joins).toBe(0)
    expect(f.seen.left).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})

test('si la cámara se va y no vuelve, el espectador prueba la otra vía', async () => {
  vi.useFakeTimers()
  try {
    const f = fakeRoom()
    const g = fakeRoom()
    joinHouse(CODE, 'viewer', f.join, g.join)
    f.deliver('hola', { role: 'camera', id: 'cam' }, 'c1')
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS * 2)
    expect(g.seen.joins).toBe(0)
    f.h.leave({ peerId: 'c1' })
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS)
    expect(g.seen.joins).toBe(1)
  } finally {
    vi.useRealTimers()
  }
})

test('si la vía principal no llega a ningún relé, el espectador pasa a la otra al momento y sin aviso', async () => {
  vi.useFakeTimers()
  try {
    const f = fakeRoom()
    const g = fakeRoom()
    const link = joinHouse(CODE, 'viewer', f.join, g.join)
    const errors: string[] = []
    link.onError((code) => errors.push(code))
    f.h.error({ code: 'relay-failed', message: 'x' })
    await vi.advanceTimersByTimeAsync(0)
    expect(g.seen.joins).toBe(1)
    expect(errors).toEqual([])
    // Si tampoco llega a ningún rastreador, ahora sí: no hay forma de emparejar.
    g.h.error({ code: 'relay-failed', message: 'x' })
    await vi.advanceTimersByTimeAsync(0)
    expect(errors).toEqual(['relay-failed'])
    // Las dos han fallado: se vuelve a probar la principal, pero al plazo de siempre.
    expect(f.seen.joins).toBe(1)
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS)
    expect(f.seen.joins).toBe(2)
  } finally {
    vi.useRealTimers()
  }
})

test('al dejar una vía, el espectador da por idos a los pares que tenía en ella y no escucha más de ella', async () => {
  vi.useFakeTimers()
  try {
    const f = fakeRoom()
    const g = fakeRoom()
    const link = joinHouse(CODE, 'viewer', f.join, g.join)
    const events: string[] = []
    link.onPeer((peerId, role) => events.push(`llega ${peerId} ${role}`))
    link.onPeerGone((peerId) => events.push(`se va ${peerId}`))
    const oldMain = { ...f.h }
    f.deliver('hola', { role: 'viewer', id: 'otro' }, 'v2')
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS)
    expect(events).toEqual(['llega v2 viewer', 'se va v2'])
    oldMain.leave({ peerId: 'v2' })
    expect(events).toEqual(['llega v2 viewer', 'se va v2'])
  } finally {
    vi.useRealTimers()
  }
})

test('la cámara: el mismo espectador por las dos vías cuenta una vez; la segunda conexión espera a que caiga la primera', async () => {
  const f = fakeRoom()
  const g = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join, g.join)
  const events: string[] = []
  link.onPeer((peerId, role) => events.push(`llega ${peerId} ${role}`))
  link.onPeerGone((peerId) => events.push(`se va ${peerId}`))
  const beats: string[] = []
  link.onBeat((_b, peerId) => beats.push(peerId))
  const nights: string[] = []
  link.onNight((_on, peerId) => nights.push(peerId))
  f.deliver('hola', { role: 'viewer', id: 'tele' }, 'n1')
  g.deliver('hola', { role: 'viewer', id: 'tele' }, 't1')
  expect(events).toEqual(['llega n1 viewer'])
  // Lo que llega por la conexión en espera no cuenta.
  g.deliver('noche', { on: true }, 't1')
  g.deliver('latido', { captureOk: true, viewers: 0 }, 't1')
  expect(nights).toEqual([])
  expect(beats).toEqual([])
  // Un aviso de salida de la que espera no dice nada.
  f.h.leave({ peerId: 'n1' })
  expect(events).toEqual(['llega n1 viewer', 'se va n1', 'llega t1 viewer'])
  // Ahora el vídeo va por la de reserva.
  const stream = {} as MediaStream
  await link.sendStream(stream, 't1')
  expect(g.streams).toEqual([{ stream, options: { target: 't1' } }])
  expect(f.streams).toEqual([])
  g.deliver('noche', { on: true }, 't1')
  expect(nights).toEqual(['t1'])
})

test('la cámara: si se va la conexión en espera, no se avisa de nada', () => {
  const f = fakeRoom()
  const g = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join, g.join)
  const events: string[] = []
  link.onPeer((peerId) => events.push(`llega ${peerId}`))
  link.onPeerGone((peerId) => events.push(`se va ${peerId}`))
  f.deliver('hola', { role: 'viewer', id: 'tele' }, 'n1')
  g.deliver('hola', { role: 'viewer', id: 'tele' }, 't1')
  g.h.leave({ peerId: 't1' })
  f.h.leave({ peerId: 'n1' })
  expect(events).toEqual(['llega n1', 'se va n1'])
})

test('dos dispositivos distintos por vías distintas cuentan los dos; un saludo sin id (página antigua) también vale', () => {
  const f = fakeRoom()
  const g = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join, g.join)
  const got: string[] = []
  link.onPeer((peerId) => got.push(peerId))
  f.deliver('hola', { role: 'viewer', id: 'a' }, 'n1')
  g.deliver('hola', { role: 'viewer', id: 'b' }, 't1')
  f.deliver('hola', { role: 'viewer' }, 'n2')
  expect(got).toEqual(['n1', 't1', 'n2'])
})

test('la cámara: el vídeo va por la vía del par; latidos, noche y cambio de pista por las dos; salir sale de las dos', async () => {
  const pcA = {} as RTCPeerConnection
  const pcB = {} as RTCPeerConnection
  const f = fakeRoom({ n1: { connection: pcA } })
  const g = fakeRoom({ t1: { connection: pcB } })
  const link = joinHouse(CODE, 'camera', f.join, g.join)
  const stream = {} as MediaStream
  await link.sendStream(stream, 't1')
  await link.sendStream(stream, 'n1')
  expect(g.streams).toEqual([{ stream, options: { target: 't1' } }])
  expect(f.streams).toEqual([{ stream, options: { target: 'n1' } }])
  link.sendBeat({ captureOk: true, viewers: 1, night: false })
  link.sendNight(true)
  for (const r of [f, g]) {
    expect(r.sent.filter((s) => s.ns === 'latido')).toHaveLength(1)
    expect(r.sent.filter((s) => s.ns === 'noche')).toHaveLength(1)
  }
  const a = {} as MediaStreamTrack
  const b = {} as MediaStreamTrack
  await link.replaceTrack(a, b)
  expect(f.replaced).toEqual([[a, b]])
  expect(g.replaced).toEqual([[a, b]])
  expect(link.connections()).toEqual([pcA, pcB])
  await link.leave()
  expect(f.seen.left).toBe(true)
  expect(g.seen.left).toBe(true)
})

test('la cámara solo avisa de "relay-failed" si fallan las dos vías; otros errores, de cualquiera', () => {
  const f = fakeRoom()
  const g = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join, g.join)
  const errors: string[] = []
  link.onError((code) => errors.push(code))
  f.h.error({ code: 'relay-failed', message: 'x' })
  expect(errors).toEqual([])
  g.h.error({ code: 'peer-connect-failed', message: 'x' })
  expect(errors).toEqual(['peer-connect-failed'])
  g.h.error({ code: 'relay-failed', message: 'x' })
  expect(errors).toEqual(['peer-connect-failed', 'relay-failed'])
})

test('sin vía de reserva, "relay-failed" se avisa como siempre y el espectador no cambia de vía', async () => {
  vi.useFakeTimers()
  try {
    const f = fakeRoom()
    const link = joinHouse(CODE, 'viewer', f.join, null)
    const errors: string[] = []
    link.onError((code) => errors.push(code))
    f.h.error({ code: 'relay-failed', message: 'x' })
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS * 3)
    expect(errors).toEqual(['relay-failed'])
    expect(f.seen.joins).toBe(1)
    expect(f.seen.left).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})

test('si fallan las dos vías, el espectador no salta de una a otra sin parar: espera SWITCH_AFTER_MS', async () => {
  vi.useFakeTimers()
  try {
    const f = fakeRoom()
    const g = fakeRoom()
    joinHouse(CODE, 'viewer', f.join, g.join)
    f.h.error({ code: 'relay-failed', message: 'x' })
    expect(g.seen.joins).toBe(1)
    g.h.error({ code: 'relay-failed', message: 'x' })
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS - 1)
    expect(f.seen.joins).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(f.seen.joins).toBe(2)
    // La principal vuelve a fallar al momento: no se cambia hasta el plazo.
    f.h.error({ code: 'relay-failed', message: 'x' })
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS - 1)
    expect(g.seen.joins).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(g.seen.joins).toBe(2)
  } finally {
    vi.useRealTimers()
  }
})

test('que se vaya un par que no es la cámara no retrasa el cambio de vía del espectador', async () => {
  vi.useFakeTimers()
  try {
    const f = fakeRoom()
    const g = fakeRoom()
    joinHouse(CODE, 'viewer', f.join, g.join)
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS / 2)
    f.deliver('hola', { role: 'viewer', id: 'otro' }, 'v2')
    f.h.leave({ peerId: 'v2' })
    f.h.leave({ peerId: 'desconocido' })
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS / 2)
    expect(g.seen.joins).toBe(1)
  } finally {
    vi.useRealTimers()
  }
})

test('sin identidad persistente de Trystero (nada en IndexedDB), por las dos vías', () => {
  const f = fakeRoom()
  const g = fakeRoom()
  joinHouse(CODE, 'camera', f.join, g.join)
  expect(f.seen.config!.identity).toBe('none')
  expect(g.seen.config!.identity).toBe('none')
})
