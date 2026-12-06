import { joinRoom, type Room } from 'trystero'
import { joinRoom as joinTorrent } from '@trystero-p2p/torrent'
import { lanPeerConnection } from './lan-connection'
import { RELAYS, TRACKERS } from './relays'

export type Role = 'camera' | 'viewer'
// night: the camera has night mode applied (the last thing a viewer asked for, and it worked).
export type Beat = { captureOk: boolean; viewers: number; night: boolean }
// Bump it (v4, v5…) whenever the protocol (messages, beats) or the meaning of the alarm changes: that way
// a new page and an old cached one never find each other. No personal data.
// v3: the message names went from Spanish ('hola', 'latido', 'noche') to English.
export const APP_ID = 'bm-house-v3'
// No STUN or TURN. On top of that, the connection is LanPeerConnection (src/lan-connection.ts): it only
// offers and accepts local network addresses, and closes a route that turns out not to be one.
export const RTC_CONFIG: RTCConfiguration = { iceServers: [] }

let lanClass: { base: typeof RTCPeerConnection; lan: typeof RTCPeerConnection } | null = null
// Created on joining (not when the module loads): that way tests without WebRTC can import this file.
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

// id: this page's (one per joinHouse). It recognises the same device if it arrives by both routes. An
// old page says hello without an id: then its peerId counts.
type Hello = { role: Role; id?: string }
type Night = { on: boolean }

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null

const toHello = (x: unknown): Hello | null => {
  if (!isObject(x) || (x.role !== 'camera' && x.role !== 'viewer')) return null
  return typeof x.id === 'string' && x.id.length > 0 && x.id.length <= 64 ? { role: x.role, id: x.id } : { role: x.role }
}

// `night` is only true if it is true; anything else (or nothing) is false, and the beat is kept:
// rejecting it over `night` would raise a false alarm after 8 s.
const toBeat = (x: unknown): Beat | null =>
  isObject(x) && typeof x.captureOk === 'boolean' && Number.isInteger(x.viewers) && (x.viewers as number) >= 0
    ? { captureOk: x.captureOk, viewers: x.viewers as number, night: x.night === true }
    : null

const toNight = (x: unknown): Night | null => (isObject(x) && typeof x.on === 'boolean' ? { on: x.on } : null)

const pageId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('')

// If the hello to a peer fails, it is retried once after this time (if the peer is still in the room).
export const HELLO_RETRY_MS = 3000
// The viewer: if the camera doesn't show up on its current route within this time, it tries the other.
// Over Nostr, the camera shows up in 0.3–2.5 s on a computer (relay check). On a phone it hasn't been
// measured: 20 s, so that switching routes doesn't cut short a slow pairing that would have worked.
export const SWITCH_AFTER_MS = 20_000

export type Join = typeof joinRoom
type RouteName = 'primary' | 'fallback'
// An open route: its Trystero room and how to send to everyone through it.
type Route = {
  name: RouteName
  room: Room
  closed: boolean
  sendBeat: (b: Beat) => void
  sendNight: (on: boolean) => void
}

// Two routes to find each other, with the same room, the same password and the same LAN-only connection:
// - primary: Nostr relays (src/relays.ts);
// - fallback: WebTorrent trackers (`fallback`; null, no fallback).
// The camera is on both from the start; on the fallback one, passive: it neither announces nor prepares
// offers, it only answers whoever looks for it (one message every 2 minutes per tracker to stay listed).
// The viewer is on only one at a time: it starts with the primary and, if the camera doesn't show up
// within SWITCH_AFTER_MS (or no relay is reached), it leaves it and tries the other, and so on until found.
// If the same device still arrives by both (the hello carries its page id), only the first connection
// counts; the other waits, without video, for the first one to drop.
export function joinHouse(code: string, role: Role, join: Join = joinRoom, fallback: Join | null = joinTorrent): Link {
  const id = pageId()
  const peerHandlers: ((peerId: string, role: Role) => void)[] = []
  const goneHandlers: ((peerId: string) => void)[] = []
  const streamHandlers: ((stream: MediaStream, peerId: string) => void)[] = []
  const beatHandlers: ((beat: Beat, peerId: string) => void)[] = []
  const nightHandlers: ((on: boolean, peerId: string) => void)[] = []
  const errorHandlers: ((code: string) => void)[] = []

  // Peers that have said hello. waiting: the same device is already here through another connection.
  type Peer = { route: Route; id: string; role: Role; waiting: boolean }
  const peers = new Map<string, Peer>()
  const routes: Route[] = []
  const failed = new Set<RouteName>() // routes that haven't reached any relay
  const retries = new Set<ReturnType<typeof setTimeout>>()
  let searchTimer: ReturnType<typeof setTimeout> | undefined
  let left = false

  const isWaiting = (peerId: string) => peers.get(peerId)?.waiting === true

  // No turnConfig: if it were there, Trystero would add its STUN servers.
  // identity 'none': without the user key Trystero stores in IndexedDB by default
  // (`trystero_identity_v1`, the same every night). It stays in memory, new on every page; we don't use it
  // (the same device is recognised by the hello's id).
  const configFor = (name: RouteName) => ({
    appId: APP_ID,
    identity: 'none' as const,
    password: code,
    rtcConfig: RTC_CONFIG,
    rtcPolyfill: lanRtc(),
    relayConfig: { urls: [...(name === 'primary' ? RELAYS : TRACKERS)] },
    ...(name === 'fallback' && role === 'camera' ? { passive: true } : {}),
  })

  function open(name: RouteName): Route {
    const room = (name === 'primary' ? join : fallback!)(configFor(name), code)
    const hello = room.makeAction<Hello>('hello')
    const beat = room.makeAction<Beat>('beat')
    const night = room.makeAction<Night>('night')
    const route: Route = {
      name,
      room,
      closed: false,
      sendBeat: (b: Beat) => void beat.send(b).catch(() => {}),
      sendNight: (on: boolean) => void night.send({ on }).catch(() => {}),
    }
    routes.push(route)
    const live = () => !left && !route.closed

    // Without a hello, the other side doesn't know our role and stays on "Looking for…": a failure is
    // reported and retried once.
    const greet = (peerId: string, retry: boolean) =>
      void hello.send({ role, id }, { target: peerId }).catch((err: unknown) => {
        console.warn('Could not say hello to peer', peerId, err)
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
      // Another hello from the same peer: reported again, as always (unless it is waiting).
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
      const otherFailed = failed.has(name === 'primary' ? 'fallback' : 'primary')
      failed.add(name)
      // Reported only if there is no route left to pair through.
      if (failed.size === (fallback ? 2 : 1)) errorHandlers.forEach((h) => h(err))
      // To the other one, right away; if the other failed too, after the usual delay (no endless hopping).
      if (searching() && !otherFailed) switchRoute()
    })
    return route
  }

  // A peer leaves: reported (if it counted) and, if the same device was waiting on another connection,
  // that one starts counting.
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
    // Only when a camera has left does the countdown to try the other route start.
    if (peer.role === 'camera') startSearch()
  }

  // Only the viewer searches, and only if there is another route and no camera.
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

  // The viewer leaves its current route (the peers it had there are taken as gone) and joins the other.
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
    void current.room.leave().catch((err: unknown) => console.warn('Could not leave the room', err))
    open(current.name === 'primary' ? 'fallback' : 'primary')
    startSearch()
  }

  open('primary')
  if (fallback && role === 'camera') open('fallback')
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
