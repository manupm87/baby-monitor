import { test, expect, vi, beforeAll, afterAll } from 'vitest'
import type { joinRoom } from 'trystero'
import { HELLO_RETRY_MS, SWITCH_AFTER_MS, joinHouse } from '../src/link'
import { MIN_HEALTHY, RELAYS, TRACKERS } from '../src/relays'

// Node has no WebRTC: a minimal RTCPeerConnection, with the accessors LanPeerConnection wraps.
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

// Hand-written fake room: records what it receives and lets events be fired.
const fakeRoom = (peers: Record<string, { connection: RTCPeerConnection | null }> = {}) => {
  const h: Record<string, Handler> = {}
  const listeners: Record<string, Handler[]> = {}
  const sent: Sent[] = []
  const streams: { stream: MediaStream; options: unknown }[] = []
  // joins: how many times it has joined; left: whether the last join has already left.
  const seen: { config?: Record<string, unknown>; roomId?: string; joins: number; left: boolean } = { joins: 0, left: false }
  const fail = { hello: 0 } // how many 'hello' sends will still fail
  const replaced: unknown[] = []
  const room = {
    onPeerJoin: (f: Handler) => void (h.join = f),
    onPeerLeave: (f: Handler) => void (h.leave = f),
    onPeerStream: (f: Handler) => void (h.stream = f),
    onError: (f: Handler) => void (h.error = f),
    makeAction: (ns: string) => ({
      send: async (data: unknown, options?: { target?: unknown }) => {
        if (ns === 'hello' && fail.hello > 0) {
          fail.hello--
          throw new Error('no channel')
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
    // Every join starts from scratch, like a new Trystero room.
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

test('joins without ICE servers', () => {
  const f = fakeRoom()
  joinHouse(CODE, 'camera', f.join, null)
  const config = f.seen.config!
  expect(config.appId).toBe('bm-house-v3')
  expect(config.password).toBe(CODE)
  expect(f.seen.roomId).toBe(CODE)
  expect(config.rtcConfig).toEqual({ iceServers: [] })
  expect('turnConfig' in config).toBe(false)
})

test('joins with our whole relay list, and still without ICE servers', () => {
  const f = fakeRoom()
  joinHouse(CODE, 'viewer', f.join, null)
  const config = f.seen.config!
  expect(config.relayConfig).toEqual({ urls: [...RELAYS] })
  expect(RELAYS.length).toBeGreaterThanOrEqual(MIN_HEALTHY)
  for (const url of RELAYS) expect(url).toMatch(/^wss:\/\//)
  expect(config.rtcConfig).toEqual({ iceServers: [] })
  expect('turnConfig' in config).toBe(false)
})

test('Trystero creates the connections with the class that only uses the local network', () => {
  const f = fakeRoom()
  joinHouse(CODE, 'viewer', f.join, null)
  const Rtc = f.seen.config!.rtcPolyfill as typeof RTCPeerConnection
  expect(typeof Rtc).toBe('function')
  expect(Rtc).not.toBe(FakeRTCPeerConnection)
  const pc = new Rtc({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] })
  expect(pc).toBeInstanceOf(FakeRTCPeerConnection)
  // The same class on every join.
  const g = fakeRoom()
  joinHouse(CODE, 'camera', g.join, null)
  expect(g.seen.config!.rtcPolyfill).toBe(Rtc)
})

test('says hello with its role to every peer that joins', () => {
  const f = fakeRoom()
  joinHouse(CODE, 'camera', f.join, null)
  f.h.join({ peerId: 'p1' })
  expect(f.sent).toContainEqual({ ns: 'hello', data: { role: 'camera', id: expect.any(String) }, target: 'p1' })
})

test('onPeer fires with the role from the received hello', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join, null)
  const got: [string, string][] = []
  link.onPeer((peerId, role) => got.push([peerId, role]))
  f.deliver('hello', { role: 'viewer' }, 'p1')
  f.deliver('hello', { role: 'x' }, 'p2')
  expect(got).toEqual([['p1', 'viewer']])
})

test('sendStream targets only that peer', async () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join, null)
  const stream = {} as MediaStream
  await link.sendStream(stream, 'p1')
  expect(f.streams).toEqual([{ stream, options: { target: 'p1' } }])
})

test('beats arrive with the peer that sends them', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'viewer', f.join, null)
  const got: unknown[] = []
  link.onBeat((beat, peerId) => got.push([beat, peerId]))
  f.deliver('beat', { captureOk: true, viewers: 2, night: true }, 'cam')
  f.deliver('beat', { captureOk: 'yes' }, 'cam')
  expect(got).toEqual([[{ captureOk: true, viewers: 2, night: true }, 'cam']])
})

test('a beat whose `night` is not true is accepted, with night false (rejecting it would raise a false alarm)', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'viewer', f.join, null)
  const got: unknown[] = []
  link.onBeat((beat) => got.push(beat))
  for (const night of [null, 'yes', 1, false]) f.deliver('beat', { captureOk: true, viewers: 1, night }, 'cam')
  expect(got).toEqual(Array(4).fill({ captureOk: true, viewers: 1, night: false }))
})

test('a beat without `night` (old cached page) is accepted, with night false', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'viewer', f.join, null)
  const got: unknown[] = []
  link.onBeat((beat) => got.push(beat))
  f.deliver('beat', { captureOk: true, viewers: 1 }, 'cam')
  expect(got).toEqual([{ captureOk: true, viewers: 1, night: false }])
})

test('sendBeat sends the beat with night', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join, null)
  link.sendBeat({ captureOk: true, viewers: 0, night: true })
  expect(f.sent).toContainEqual({ ns: 'beat', data: { captureOk: true, viewers: 0, night: true }, target: undefined })
})

test('sendNight asks every peer for night mode', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'viewer', f.join, null)
  link.sendNight(true)
  link.sendNight(false)
  expect(f.sent.filter((s) => s.ns === 'night')).toEqual([
    { ns: 'night', data: { on: true }, target: undefined },
    { ns: 'night', data: { on: false }, target: undefined },
  ])
})

test('onNight validates what arrives', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join, null)
  const got: unknown[] = []
  link.onNight((on, peerId) => got.push([on, peerId]))
  f.deliver('night', { on: true }, 'v1')
  f.deliver('night', { on: 'yes' }, 'v1')
  f.deliver('night', null, 'v1')
  f.deliver('night', { on: false }, 'v2')
  expect(got).toEqual([
    [true, 'v1'],
    [false, 'v2'],
  ])
})

test('onError delivers the code', () => {
  const f = fakeRoom()
  const link = joinHouse(CODE, 'viewer', f.join, null)
  const got: string[] = []
  link.onError((code) => got.push(code))
  f.h.error({ code: 'peer-connect-failed', message: 'x' })
  expect(got).toEqual(['peer-connect-failed'])
})

test('connections skips peers without a connection', () => {
  const pcA = {} as RTCPeerConnection
  const f = fakeRoom({ a: { connection: pcA }, b: { connection: null } })
  const link = joinHouse(CODE, 'viewer', f.join, null)
  expect(link.connections()).toEqual([pcA])
})

test('if the hello fails, it warns in the console and retries once after 3 s if the peer is still there', async () => {
  vi.useFakeTimers()
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const f = fakeRoom()
    f.fail.hello = 2
    joinHouse(CODE, 'camera', f.join, null)
    f.peers.p1 = { connection: null }
    f.h.join({ peerId: 'p1' })
    await vi.advanceTimersByTimeAsync(0)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(f.sent).toEqual([])
    await vi.advanceTimersByTimeAsync(HELLO_RETRY_MS)
    // The second attempt fails too: it warns, but there is no third.
    expect(warn).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(HELLO_RETRY_MS * 3)
    expect(f.sent).toEqual([])
    expect(warn).toHaveBeenCalledTimes(2)

    f.fail.hello = 1
    f.peers.p2 = { connection: null }
    f.h.join({ peerId: 'p2' })
    await vi.advanceTimersByTimeAsync(HELLO_RETRY_MS)
    expect(f.sent).toEqual([{ ns: 'hello', data: { role: 'camera', id: expect.any(String) }, target: 'p2' }])
  } finally {
    warn.mockRestore()
    vi.useRealTimers()
  }
})

test('does not retry the hello to a peer that left, nor after leave()', async () => {
  vi.useFakeTimers()
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    const f = fakeRoom()
    f.fail.hello = 1
    joinHouse(CODE, 'camera', f.join, null)
    f.peers.p1 = { connection: null }
    f.h.join({ peerId: 'p1' })
    await vi.advanceTimersByTimeAsync(0)
    delete f.peers.p1 // left
    await vi.advanceTimersByTimeAsync(HELLO_RETRY_MS)
    expect(f.sent).toEqual([])

    const g = fakeRoom()
    g.fail.hello = 1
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

// --- Fallback route (BitTorrent) ---
// f: the primary route (Nostr); g: the fallback one (BitTorrent trackers).

test('the camera opens both routes from the start; the fallback one passive and with the same safe configuration', () => {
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
    expect(config.appId).toBe('bm-house-v3')
    expect(config.password).toBe(CODE)
    expect(config.rtcConfig).toEqual({ iceServers: [] })
    expect('turnConfig' in config).toBe(false)
  }
  expect(spare.rtcPolyfill).toBe(main.rtcPolyfill)
  expect(g.seen.roomId).toBe(CODE)
})

test('the viewer starts on the primary route only', () => {
  const f = fakeRoom()
  const g = fakeRoom()
  joinHouse(CODE, 'viewer', f.join, g.join)
  expect(f.seen.joins).toBe(1)
  expect(g.seen.joins).toBe(0)
})

test('with no camera on a route, the viewer moves to the other (active) and later back, never being on both', async () => {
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

test('if the camera says hello in time, the viewer does not switch routes', async () => {
  vi.useFakeTimers()
  try {
    const f = fakeRoom()
    const g = fakeRoom()
    const link = joinHouse(CODE, 'viewer', f.join, g.join)
    const got: string[] = []
    link.onPeer((peerId) => got.push(peerId))
    f.deliver('hello', { role: 'camera', id: 'cam' }, 'c1')
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS * 3)
    expect(got).toEqual(['c1'])
    expect(g.seen.joins).toBe(0)
    expect(f.seen.left).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})

test('if the camera leaves and does not come back, the viewer tries the other route', async () => {
  vi.useFakeTimers()
  try {
    const f = fakeRoom()
    const g = fakeRoom()
    joinHouse(CODE, 'viewer', f.join, g.join)
    f.deliver('hello', { role: 'camera', id: 'cam' }, 'c1')
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS * 2)
    expect(g.seen.joins).toBe(0)
    f.h.leave({ peerId: 'c1' })
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS)
    expect(g.seen.joins).toBe(1)
  } finally {
    vi.useRealTimers()
  }
})

test('if the primary route reaches no relay, the viewer moves to the other at once and without an error', async () => {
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
    // If it reaches no tracker either, now it is reported: there is no way to pair.
    g.h.error({ code: 'relay-failed', message: 'x' })
    await vi.advanceTimersByTimeAsync(0)
    expect(errors).toEqual(['relay-failed'])
    // Both have failed: the primary is tried again, but after the usual delay.
    expect(f.seen.joins).toBe(1)
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS)
    expect(f.seen.joins).toBe(2)
  } finally {
    vi.useRealTimers()
  }
})

test('on leaving a route, the viewer takes the peers it had there as gone and stops listening to it', async () => {
  vi.useFakeTimers()
  try {
    const f = fakeRoom()
    const g = fakeRoom()
    const link = joinHouse(CODE, 'viewer', f.join, g.join)
    const events: string[] = []
    link.onPeer((peerId, role) => events.push(`joins ${peerId} ${role}`))
    link.onPeerGone((peerId) => events.push(`leaves ${peerId}`))
    const oldMain = { ...f.h }
    f.deliver('hello', { role: 'viewer', id: 'other' }, 'v2')
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS)
    expect(events).toEqual(['joins v2 viewer', 'leaves v2'])
    oldMain.leave({ peerId: 'v2' })
    expect(events).toEqual(['joins v2 viewer', 'leaves v2'])
  } finally {
    vi.useRealTimers()
  }
})

test('the camera: the same viewer on both routes counts once; the second connection waits for the first to drop', async () => {
  const f = fakeRoom()
  const g = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join, g.join)
  const events: string[] = []
  link.onPeer((peerId, role) => events.push(`joins ${peerId} ${role}`))
  link.onPeerGone((peerId) => events.push(`leaves ${peerId}`))
  const beats: string[] = []
  link.onBeat((_b, peerId) => beats.push(peerId))
  const nights: string[] = []
  link.onNight((_on, peerId) => nights.push(peerId))
  f.deliver('hello', { role: 'viewer', id: 'tv' }, 'n1')
  g.deliver('hello', { role: 'viewer', id: 'tv' }, 't1')
  expect(events).toEqual(['joins n1 viewer'])
  // What arrives over the waiting connection does not count.
  g.deliver('night', { on: true }, 't1')
  g.deliver('beat', { captureOk: true, viewers: 0 }, 't1')
  expect(nights).toEqual([])
  expect(beats).toEqual([])
  // A leave notice from the waiting one says nothing.
  f.h.leave({ peerId: 'n1' })
  expect(events).toEqual(['joins n1 viewer', 'leaves n1', 'joins t1 viewer'])
  // Now the video goes over the fallback one.
  const stream = {} as MediaStream
  await link.sendStream(stream, 't1')
  expect(g.streams).toEqual([{ stream, options: { target: 't1' } }])
  expect(f.streams).toEqual([])
  g.deliver('night', { on: true }, 't1')
  expect(nights).toEqual(['t1'])
})

test('the camera: if the waiting connection leaves, nothing is reported', () => {
  const f = fakeRoom()
  const g = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join, g.join)
  const events: string[] = []
  link.onPeer((peerId) => events.push(`joins ${peerId}`))
  link.onPeerGone((peerId) => events.push(`leaves ${peerId}`))
  f.deliver('hello', { role: 'viewer', id: 'tv' }, 'n1')
  g.deliver('hello', { role: 'viewer', id: 'tv' }, 't1')
  g.h.leave({ peerId: 't1' })
  f.h.leave({ peerId: 'n1' })
  expect(events).toEqual(['joins n1', 'leaves n1'])
})

test('two different devices on different routes both count; a hello without an id (old page) is accepted too', () => {
  const f = fakeRoom()
  const g = fakeRoom()
  const link = joinHouse(CODE, 'camera', f.join, g.join)
  const got: string[] = []
  link.onPeer((peerId) => got.push(peerId))
  f.deliver('hello', { role: 'viewer', id: 'a' }, 'n1')
  g.deliver('hello', { role: 'viewer', id: 'b' }, 't1')
  f.deliver('hello', { role: 'viewer' }, 'n2')
  expect(got).toEqual(['n1', 't1', 'n2'])
})

test('the camera: video goes over the peer\'s route; beats, night and track replacement over both; leaving leaves both', async () => {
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
    expect(r.sent.filter((s) => s.ns === 'beat')).toHaveLength(1)
    expect(r.sent.filter((s) => s.ns === 'night')).toHaveLength(1)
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

test('the camera only reports "relay-failed" if both routes fail; other errors, from either', () => {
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

test('without a fallback route, "relay-failed" is reported as always and the viewer does not switch routes', async () => {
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

test('if both routes fail, the viewer does not hop between them endlessly: it waits SWITCH_AFTER_MS', async () => {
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
    // The primary fails again at once: no switch until the delay is up.
    f.h.error({ code: 'relay-failed', message: 'x' })
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS - 1)
    expect(g.seen.joins).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(g.seen.joins).toBe(2)
  } finally {
    vi.useRealTimers()
  }
})

test('a peer that is not the camera leaving does not delay the viewer\'s route switch', async () => {
  vi.useFakeTimers()
  try {
    const f = fakeRoom()
    const g = fakeRoom()
    joinHouse(CODE, 'viewer', f.join, g.join)
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS / 2)
    f.deliver('hello', { role: 'viewer', id: 'other' }, 'v2')
    f.h.leave({ peerId: 'v2' })
    f.h.leave({ peerId: 'unknown' })
    await vi.advanceTimersByTimeAsync(SWITCH_AFTER_MS / 2)
    expect(g.seen.joins).toBe(1)
  } finally {
    vi.useRealTimers()
  }
})

test('no persistent Trystero identity (nothing in IndexedDB), on both routes', () => {
  const f = fakeRoom()
  const g = fakeRoom()
  joinHouse(CODE, 'camera', f.join, g.join)
  expect(f.seen.config!.identity).toBe('none')
  expect(g.seen.config!.identity).toBe('none')
})
