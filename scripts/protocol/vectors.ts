// Builds the shared test vectors (docs/protocol-vectors.json) with the reference implementation.
// The iOS kit (ios/BabyMonitorKit) and the Android core (android/core) both check this file, so the two
// apps agree byte for byte. See docs/protocol.md, "Test vectors".
import {
  LINK_PREFIX,
  LULLABIES,
  MAGIC,
  MAX_FRAME,
  Malformed,
  NONCE_SIZE,
  SERVICE_TYPE,
  VERSION,
  base64url,
  canonical,
  frame,
  hex,
  isAllowedCandidate,
  isLocal,
  keyFromLink,
  link,
  normalize,
  open,
  preamble,
  seal,
  serviceName,
  sessionKeys,
} from './reference.ts'

const utf8 = (s: string) => new TextEncoder().encode(s)
const counting = (from: number, length: number) => Uint8Array.from({ length }, (_, i) => (from + i) & 0xff)
const repeated = (byte: number, length: number) => new Uint8Array(length).fill(byte)

const SDP = 'v=0\r\no=- 4611731400430051336 2 IN IP4 127.0.0.1\r\ns=-\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\n'

// Every message type and every optional field, in canonical form. Each implementation must read each one
// and write it back to exactly the same text.
const MESSAGES: object[] = [
  { t: 'hello', role: 'camera', id: '6F0C2D52-6A11-4B8E-9C3A-0D1E2F3A4B5C', v: 1 },
  { t: 'hello', role: 'viewer', id: 'viewer-1', v: 1 },
  { t: 'offer', sdp: SDP },
  { t: 'answer', sdp: SDP },
  { t: 'candidate', sdp: 'candidate:842163049 1 udp 1677729535 192.168.1.20 54321 typ host generation 0', mid: '0', line: 0 },
  { t: 'candidate', sdp: 'candidate:1 1 udp 2122260223 fe80::1 50000 typ host', line: 1 },
  { t: 'heartbeat', streaming: true, video: true, viewers: 2, night: false },
  { t: 'heartbeat', streaming: true, video: false, viewers: 1, night: true, reason: 'The app is in the background', cause: 'background', lullaby: 'twinkle' },
  { t: 'heartbeat', streaming: false, video: false, viewers: 0, night: false, reason: 'A call has the microphone — try again… ✓' },
  { t: 'heartbeat', streaming: false, video: false, viewers: 1, night: false, reason: 'Una llamada u otra app está usando el micrófono', cause: 'microphone-interrupted' },
  { t: 'heartbeat', streaming: true, video: false, viewers: 1, night: false, cause: 'camera-in-use' },
  { t: 'heartbeat', streaming: true, video: true, viewers: 1, night: true, battery: 45, charging: true, thermal: 'nominal' },
  { t: 'heartbeat', streaming: true, video: true, viewers: 2, night: false, battery: 0, charging: false, thermal: 'critical' },
  { t: 'heartbeat', streaming: true, video: true, viewers: 1, night: false, battery: 100, charging: true },
  { t: 'heartbeat', streaming: true, video: false, viewers: 1, night: false, reason: 'The phone is too hot', cause: 'overheated', thermal: 'serious' },
  { t: 'heartbeat', streaming: true, video: true, viewers: 1, night: false, charging: false, thermal: 'fair' },
  { t: 'heartbeat', streaming: true, video: true, viewers: 1, night: false, reason: 'say "hi"\\ \tnow\n' },
  { t: 'night', on: true },
  { t: 'night', on: false },
  ...LULLABIES.map((id) => ({ t: 'lullaby', id })),
  { t: 'lullaby' },
  { t: 'photo' },
  { t: 'photo', jpg: btoa(String.fromCharCode(0xff, 0xd8, 0xff, 0xfb, 0xff, 0xbf, 0x00)) },
  { t: 'bye' },
]

// How readers treat other texts: the canonical form they read, "ignored" (an unknown type) or "malformed".
const READINGS: string[] = [
  ' { "v" : 1 , "id" : "viewer-1" , "role" : "viewer" , "t" : "hello" } ',
  '{"t":"hello","role":"viewer","id":"viewer-1","v":1,"os":"android"}',
  '{"t":"hello","role":"viewer","id":"viewer-1","v":2}',
  '{"t":"hello","role":"viewer","id":"viewer-1","v":1.0}',
  '{"t":"hello","role":"camara","id":"x","v":1}',
  '{"t":"hello","role":"viewer","id":"x","v":"1"}',
  '{"t":"hello","role":"viewer","id":"x","v":1.5}',
  '{"t":"hello","role":"viewer","v":1}',
  '{"t":"hello","role":"viewer","id":7,"v":1}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false}',
  '{"t":"heartbeat","streaming":true,"video":null,"viewers":1,"night":false,"reason":null,"lullaby":null}',
  '{"t":"heartbeat","streaming":"true","viewers":1,"night":false}',
  '{"t":"heartbeat","streaming":1,"viewers":1,"night":false}',
  '{"t":"heartbeat","streaming":true,"night":false}',
  '{"t":"heartbeat","streaming":true,"viewers":true,"night":false}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"reason":5}',
  '{"t":"heartbeat","streaming":true,"video":false,"viewers":1,"night":false,"reason":"Busy","cause":"cause-from-the-future"}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"cause":null}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"cause":3}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"battery":15,"charging":false,"thermal":"serious"}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"battery":20.0}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"battery":null,"charging":null,"thermal":null}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"thermal":"thermal-from-the-future"}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"battery":101}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"battery":-1}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"battery":45.5}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"battery":"45"}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"battery":true}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"charging":1}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"charging":"true"}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"thermal":2}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"lullaby":false}',
  '{"t":"heartbeat","streaming":true,"viewers":1,"night":false,"lullaby":"lullaby-from-the-future"}',
  '{"t":"candidate","sdp":"candidate:x","line":0,"mid":null}',
  '{"t":"candidate","sdp":"candidate:x","mid":"0"}',
  '{"t":"candidate","sdp":"candidate:x","line":0,"mid":3}',
  '{"t":"candidate","sdp":"candidate:x","line":4294967296}',
  '{"t":"offer"}',
  '{"t":"answer","sdp":null}',
  '{"t":"night","on":1}',
  '{"t":"night"}',
  '{"t":"lullaby","id":null}',
  '{"t":"lullaby","id":"unknown-tune"}',
  '{"t":"lullaby","id":3}',
  '{"t":"photo","jpg":null}',
  '{"t":"photo","jpg":"not base64!"}',
  '{"t":"photo","jpg":"/9j/"}',
  '{"t":"bye","why":"tired"}',
  '{"t":"dance","with":"the baby"}',
  '{"t":5}',
  '{"type":"hello"}',
  '[{"t":"bye"}]',
  '"bye"',
  'not json',
  '',
]

const LOCAL = ['10.0.0.1', '10.255.255.255', '172.16.0.1', '172.31.255.255', '192.168.1.20', '169.254.10.20',
  'fe80::1', 'FE80::1C2D:3E4F', 'fe80::1%en0', 'fd12:3456:789a::1', 'fc00::1',
  '0b6c8d3e-1234-4c3a-9d2e-1f2a3b4c5d6e.local', 'Living-Room-iPhone.local']
const NOT_LOCAL = ['8.8.8.8', '172.15.255.255', '172.32.0.1', '192.169.0.1', '100.64.0.1', '127.0.0.1', '0.0.0.0',
  '255.255.255.255', '256.1.1.1', '192.168.1', '::1', '::', '2001:db8::1', 'fec0::1', '::ffff:192.168.1.1',
  'localhost', 'example.com', '']

const CANDIDATES: [string, boolean][] = [
  ['candidate:842163049 1 udp 1677729535 192.168.1.20 54321 typ host generation 0', true],
  ['a=candidate:842163049 1 udp 1677729535 192.168.1.20 54321 typ host generation 0', true],
  ['candidate:1 1 udp 2122260223 fe80::1 50000 typ host', true],
  ['candidate:2 1 udp 2122260223 0b6c8d3e-1234-4c3a-9d2e-1f2a3b4c5d6e.local 50000 typ host', true],
  ['candidate:3 1 udp 1686052607 83.44.12.9 50000 typ srflx raddr 192.168.1.20 rport 50000', false],
  ['candidate:4 1 udp 1686052607 192.168.1.20 50000 typ srflx raddr 0.0.0.0 rport 0', false],
  ['candidate:5 1 udp 41885439 192.168.1.20 50000 typ relay raddr 192.168.1.20 rport 50000', false],
  ['candidate:6 1 udp 2122260223 2001:db8::1 50000 typ host', false],
  ['candidate:7 1 udp 2122260223 8.8.8.8 50000 typ host', false],
  ['candidate:8 1 udp 2122260223 192.168.1.20 50000', false],
  ['192.168.1.20 50000 typ host', false],
  ['', false],
]

export async function buildVectors() {
  const keys = [counting(0x00, 32), repeated(0x07, 32), repeated(0xff, 32)]
  const houseKeys = await Promise.all(
    keys.map(async (key) => ({ key: hex(key), base64url: base64url(key), link: link(key), serviceName: await serviceName(key) })),
  )

  const good = keys[0]
  const goodText = base64url(good)
  const validLinks = [
    link(good),
    `  ${link(good)}\n`,
    `\t${link(keys[1])}\r\n`,
    `BABYMONITOR://HOME#${goodText}`,
    `babymonitor://home/#${base64url(keys[2])}`,
  ].map((text) => ({ text, key: hex(keyFromLink(text)!) }))
  const invalidLinks = [
    `https://home#${goodText}`,
    `babymonitor://casa#${goodText}`,
    `babymonitor://other#${goodText}`,
    `babymonitor:home#${goodText}`,
    'babymonitor://home#',
    'babymonitor://home',
    `babymonitor://home?${goodText}`,
    'babymonitor://home#abc',
    `babymonitor://home#${goodText}=`,
    `babymonitor://home#${goodText}A`,
    `babymonitor://home#${goodText.slice(0, 42)}+`,
    `babymonitor://home#${base64url(counting(0, 33))}`,
    `babymonitor://home#${base64url(counting(0, 31))}`,
    goodText,
    '',
  ]
  for (const text of invalidLinks) if (keyFromLink(text) !== null) throw new Error(`should be invalid: ${text}`)

  const house = counting(0x40, 32)
  const viewerNonce = counting(0x00, NONCE_SIZE)
  const cameraNonce = counting(0x10, NONCE_SIZE)
  const session = await sessionKeys(house, viewerNonce, cameraNonce)
  const otherSession = await sessionKeys(keys[1], repeated(0xaa, NONCE_SIZE), repeated(0x55, NONCE_SIZE))
  const sessions = [
    { houseKey: hex(house), viewerNonce: hex(viewerNonce), cameraNonce: hex(cameraNonce), cameraToViewer: hex(session.cameraToViewer), viewerToCamera: hex(session.viewerToCamera) },
    { houseKey: hex(keys[1]), viewerNonce: 'aa'.repeat(NONCE_SIZE), cameraNonce: '55'.repeat(NONCE_SIZE), cameraToViewer: hex(otherSession.cameraToViewer), viewerToCamera: hex(otherSession.viewerToCamera) },
  ]

  const viewerHello = canonical({ t: 'hello', role: 'viewer', id: 'viewer-1', v: 1 })
  const cameraHello = canonical({ t: 'hello', role: 'camera', id: 'camera-1', v: 1 })
  const beat = canonical({ t: 'heartbeat', streaming: true, video: true, viewers: 1, night: false })
  const sealedCases: [Uint8Array, bigint, string][] = [
    [session.viewerToCamera, 0n, viewerHello],
    [session.viewerToCamera, 1n, viewerHello],
    [session.cameraToViewer, 0n, cameraHello],
    [session.cameraToViewer, 2n, beat],
    [session.cameraToViewer, 4294967296n, beat],
    [session.cameraToViewer, 7n, ''],
  ]
  const sealed = await Promise.all(
    sealedCases.map(async ([key, counter, text]) => {
      const box = await seal(key, counter, utf8(text))
      if (new TextDecoder().decode(await open(key, counter, box)) !== text) throw new Error('round trip')
      return { key: hex(key), counter: counter.toString(), plaintext: text, sealed: hex(box), frame: hex(frame(box)) }
    }),
  )

  // A whole connection, from each side: the preamble, then the messages it sends, in order.
  const viewerSends = [viewerHello, canonical({ t: 'answer', sdp: SDP }), canonical({ t: 'night', on: true })]
  const cameraSends = [cameraHello, canonical({ t: 'offer', sdp: SDP }), beat]
  const stream = async (nonce: Uint8Array, key: Uint8Array, messages: string[]) => {
    const parts = [preamble(nonce)]
    for (const [i, m] of messages.entries()) parts.push(frame(await seal(key, BigInt(i), utf8(m))))
    return hex(new Uint8Array(parts.flatMap((p) => [...p])))
  }
  const handshake = {
    houseKey: hex(house),
    viewerNonce: hex(viewerNonce),
    cameraNonce: hex(cameraNonce),
    viewerSends,
    cameraSends,
    viewerToCamera: await stream(viewerNonce, session.viewerToCamera, viewerSends),
    cameraToViewer: await stream(cameraNonce, session.cameraToViewer, cameraSends),
  }

  const messages = MESSAGES.map((m) => {
    const text = canonical(m as never)
    if (normalize(text) !== text) throw new Error(`not canonical: ${text}`)
    return text
  })
  const readings = READINGS.map((text) => {
    try {
      return { text, reads: normalize(text) ?? 'ignored' }
    } catch (e) {
      if (e instanceof Malformed) return { text, reads: 'malformed' }
      throw e
    }
  })

  return {
    version: VERSION,
    constants: {
      serviceType: SERVICE_TYPE,
      magic: hex(MAGIC),
      nonceSize: NONCE_SIZE,
      maxFrame: MAX_FRAME,
      linkPrefix: LINK_PREFIX,
      lullabies: [...LULLABIES],
    },
    houseKeys,
    links: { valid: validLinks, invalid: invalidLinks },
    sessionKeys: sessions,
    sealed,
    handshake,
    messages,
    readings,
    localAddresses: {
      local: LOCAL.map((a) => (isLocal(a) ? a : fail(a))),
      notLocal: NOT_LOCAL.map((a) => (isLocal(a) ? fail(a) : a)),
    },
    candidates: CANDIDATES.map(([sdp, allowed]) => (isAllowedCandidate(sdp) === allowed ? { sdp, allowed } : fail(sdp))),
  }
}

function fail(what: string): never {
  throw new Error(`the reference disagrees with the expected value: ${what}`)
}
