import { test, expect } from 'vitest'
import { lanPeerConnection } from '../src/lan-connection'

const cand = (addr: string, typ = 'host') => `candidate:1 1 udp 2122260223 ${addr} 54321 typ ${typ} generation 0`
const sdp = (...lines: string[]) => ['v=0', 'm=audio 9 UDP/TLS/RTP/SAVPF 111', ...lines.map((l) => `a=${l}`), ''].join('\r\n')

type Desc = { type: RTCSdpType; sdp: string } | null

// Una RTCPeerConnection falsa escrita a mano, con los miembros que usa Trystero como accesores
// del prototipo (igual que en el navegador).
class FakePC extends EventTarget {
  config: RTCConfiguration | undefined
  added: unknown[] = []
  remote: unknown[] = []
  closed = 0
  stats: Record<string, unknown>[] = []
  state: RTCPeerConnectionState = 'new'
  local: { localDescription: Desc; currentLocalDescription: Desc; pendingLocalDescription: Desc } = {
    localDescription: null,
    currentLocalDescription: null,
    pendingLocalDescription: null,
  }
  private iceHandler: ((e: Event) => void) | null = null

  constructor(config?: RTCConfiguration) {
    super()
    this.config = config
    // Como el atributo nativo: el manejador `onicecandidate` recibe los eventos que se despachan.
    EventTarget.prototype.addEventListener.call(this, 'icecandidate', (e) => this.iceHandler?.call(this, e))
  }
  get localDescription() {
    return this.local.localDescription
  }
  get currentLocalDescription() {
    return this.local.currentLocalDescription
  }
  get pendingLocalDescription() {
    return this.local.pendingLocalDescription
  }
  get onicecandidate() {
    return this.iceHandler
  }
  set onicecandidate(h: ((e: Event) => void) | null) {
    this.iceHandler = h
  }
  get connectionState() {
    return this.state
  }
  async addIceCandidate(c?: unknown) {
    this.added.push(c)
  }
  async setRemoteDescription(d: unknown) {
    this.remote.push(d)
  }
  async getStats() {
    return new Map(this.stats.map((r) => [r.id as string, r]))
  }
  close() {
    this.closed++
    this.state = 'closed'
  }
  // Pruebas: el navegador encuentra un candidato local (null = fin de candidatos).
  fireIce(candidate: string | null) {
    const event = Object.assign(new Event('icecandidate'), { candidate: candidate === null ? null : { candidate } })
    this.dispatchEvent(event)
  }
  connect() {
    this.state = 'connected'
    this.dispatchEvent(new Event('connectionstatechange'))
  }
}

const LanPC = lanPeerConnection(FakePC as unknown as typeof RTCPeerConnection)
const make = (config?: RTCConfiguration) => {
  const pc = new LanPC(config) as unknown as FakePC & RTCPeerConnection
  return pc
}
const flush = () => new Promise((r) => setTimeout(r, 0))

test('fuerza iceServers vacío, venga lo que venga', () => {
  const pc = make({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }], bundlePolicy: 'max-bundle' })
  expect(pc.config).toEqual({ iceServers: [], bundlePolicy: 'max-bundle' })
  expect(make().config).toEqual({ iceServers: [] })
})

test('la descripción local se lee filtrada, con su tipo', () => {
  const pc = make()
  const raw = sdp(cand('192.168.1.20'), cand('2a02:1234::1'), cand('83.40.1.2', 'srflx'), 'fingerprint:sha-256 AA')
  const clean = sdp(cand('192.168.1.20'), 'fingerprint:sha-256 AA')
  expect(pc.localDescription).toBeNull()
  pc.local.localDescription = { type: 'offer', sdp: raw }
  pc.local.currentLocalDescription = { type: 'answer', sdp: raw }
  pc.local.pendingLocalDescription = { type: 'offer', sdp: raw }
  expect(pc.localDescription?.type).toBe('offer')
  expect(pc.localDescription?.sdp).toBe(clean)
  expect(pc.localDescription?.toJSON()).toEqual({ type: 'offer', sdp: clean })
  expect(pc.currentLocalDescription?.sdp).toBe(clean)
  expect(pc.currentLocalDescription?.type).toBe('answer')
  expect(pc.pendingLocalDescription?.sdp).toBe(clean)
})

test('onicecandidate solo recibe candidatos de la red local, y el fin de candidatos', () => {
  const pc = make()
  const got: (string | null)[] = []
  const handler = (e: Event) => void got.push((e as RTCPeerConnectionIceEvent).candidate?.candidate ?? null)
  pc.onicecandidate = handler
  expect(pc.onicecandidate).toBe(handler)
  pc.fireIce(cand('192.168.1.20'))
  pc.fireIce(cand('2a02:1234::1'))
  pc.fireIce(cand('83.40.1.2', 'srflx'))
  pc.fireIce(cand('abc.local'))
  pc.fireIce(null)
  expect(got).toEqual([cand('192.168.1.20'), cand('abc.local'), null])
  pc.onicecandidate = null
  pc.fireIce(cand('192.168.1.20'))
  expect(got).toHaveLength(3)
})

test('addEventListener("icecandidate") también filtra, y removeEventListener lo quita', () => {
  const pc = make()
  const got: (string | null)[] = []
  const fn = (e: Event) => got.push((e as RTCPeerConnectionIceEvent).candidate?.candidate ?? null)
  const obj = { handleEvent: (e: Event) => got.push(`obj ${(e as RTCPeerConnectionIceEvent).candidate?.candidate ?? null}`) }
  pc.addEventListener('icecandidate', fn)
  pc.addEventListener('icecandidate', obj)
  pc.fireIce(cand('8.8.8.8'))
  pc.fireIce(cand('10.0.0.2'))
  pc.fireIce(null)
  expect(got).toEqual([cand('10.0.0.2'), `obj ${cand('10.0.0.2')}`, null, 'obj null'])
  pc.removeEventListener('icecandidate', fn)
  pc.removeEventListener('icecandidate', obj)
  pc.fireIce(cand('10.0.0.2'))
  expect(got).toHaveLength(4)
})

test('los demás eventos llegan sin tocar', () => {
  const pc = make()
  let n = 0
  const fn = () => n++
  pc.addEventListener('iceconnectionstatechange', fn)
  pc.dispatchEvent(new Event('iceconnectionstatechange'))
  pc.removeEventListener('iceconnectionstatechange', fn)
  pc.dispatchEvent(new Event('iceconnectionstatechange'))
  expect(n).toBe(1)
})

test('addIceCandidate no añade candidatos de fuera de la red local', async () => {
  const pc = make()
  await pc.addIceCandidate({ candidate: cand('2a02:1234::1'), sdpMid: '0' })
  await pc.addIceCandidate({ candidate: cand('192.168.1.20', 'srflx'), sdpMid: '0' })
  await pc.addIceCandidate({ candidate: `a=${cand('83.40.1.2')}`, sdpMid: '0' })
  expect(pc.added).toEqual([])
  const lan = { candidate: cand('192.168.1.20'), sdpMid: '0' }
  await pc.addIceCandidate(lan)
  await pc.addIceCandidate({ candidate: '', sdpMid: '0' }) // fin de candidatos: sin dirección
  await pc.addIceCandidate()
  expect(pc.added).toEqual([lan, { candidate: '', sdpMid: '0' }, undefined])
})

test('setRemoteDescription filtra el SDP antes de aplicarlo', async () => {
  const pc = make()
  await pc.setRemoteDescription({ type: 'offer', sdp: sdp(cand('10.0.0.2'), cand('2a02:1234::1'), 'ice-ufrag:x') })
  expect(pc.remote).toEqual([{ type: 'offer', sdp: sdp(cand('10.0.0.2'), 'ice-ufrag:x') }])
  await pc.setRemoteDescription({ type: 'rollback' })
  expect(pc.remote[1]).toEqual({ type: 'rollback' })
})

const statsFor = (local: Record<string, unknown>, remote: Record<string, unknown>) => [
  { id: 'T', type: 'transport', selectedCandidatePairId: 'P' },
  { id: 'P', type: 'candidate-pair', localCandidateId: 'L', remoteCandidateId: 'R' },
  { id: 'L', type: 'local-candidate', ...local },
  { id: 'R', type: 'remote-candidate', ...remote },
]

test('conectada por una ruta con una dirección pública visible: se cierra', async () => {
  const pc = make()
  let changes = 0
  pc.addEventListener('connectionstatechange', () => changes++)
  pc.stats = statsFor({ candidateType: 'host', address: '192.168.1.20' }, { candidateType: 'prflx', address: '2a02:1234::1' })
  pc.connect()
  await flush()
  expect(pc.closed).toBe(1)
  // Se avisa para que quien la usa (Trystero) vea que está cerrada.
  expect(changes).toBe(2)
})

test('conectada por la red local, o con las direcciones ocultas: sigue abierta', async () => {
  const lan = make()
  lan.stats = statsFor({ candidateType: 'host', address: '192.168.1.20' }, { candidateType: 'prflx', address: '192.168.1.30' })
  lan.connect()
  const hidden = make()
  hidden.stats = statsFor({ candidateType: 'host', address: '192.168.1.20' }, { candidateType: 'prflx', address: '' })
  hidden.connect()
  const nothing = make()
  nothing.stats = statsFor({ candidateType: 'host' }, { candidateType: 'host' })
  nothing.connect()
  const noPair = make()
  noPair.connect()
  await flush()
  expect([lan.closed, hidden.closed, nothing.closed, noPair.closed]).toEqual([0, 0, 0, 0])
})

test('getStats que falla no cierra ni lanza', async () => {
  const pc = make()
  pc.getStats = async () => {
    throw new Error('closed')
  }
  pc.connect()
  await flush()
  expect(pc.closed).toBe(0)
})

// N2: "local" se juzga por la dirección del otro lado; una /64 compartida es el mismo enlace.
const G1 = '2a02:1234:5678:9abc::1'
const connectWith = async (local: Record<string, unknown>, remote: Record<string, unknown>) => {
  const pc = make()
  pc.stats = statsFor(local, remote)
  pc.connect()
  await flush()
  return pc.closed
}

test('IPv6 global propia con un ".local" al otro lado (casa con IPv6): no se cierra', async () => {
  expect(await connectWith({ candidateType: 'host', address: G1 }, { candidateType: 'host', address: 'abc.local' })).toBe(0)
  expect(await connectWith({ candidateType: 'host', address: G1 }, { candidateType: 'prflx', address: '' })).toBe(0)
})

test('IPv6 global en los dos lados, en la misma /64: no se cierra', async () => {
  expect(await connectWith({ candidateType: 'host', address: G1 }, { candidateType: 'prflx', address: '2a02:1234:5678:9abc::77' })).toBe(0)
})

test('IPv6 global en los dos lados, en otra /64: se cierra', async () => {
  expect(await connectWith({ candidateType: 'host', address: G1 }, { candidateType: 'prflx', address: '2a02:1234:5678:9abd::77' })).toBe(1)
})

test('IPv4 pública al otro lado: se cierra; IPv4 privada al otro lado con IPv6 global propia: no', async () => {
  expect(await connectWith({ candidateType: 'host', address: '192.168.1.20' }, { candidateType: 'prflx', address: '83.40.1.2' })).toBe(1)
  expect(await connectWith({ candidateType: 'host', address: G1 }, { candidateType: 'host', address: '192.168.1.30' })).toBe(0)
})

test('la dirección local sola nunca cierra', async () => {
  expect(await connectWith({ candidateType: 'host', address: '83.40.1.2' }, { candidateType: 'host' })).toBe(0)
})
