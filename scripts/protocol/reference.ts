// Reference implementation of the native app protocol, version 1 (docs/protocol.md).
// Only crypto.subtle and TextEncoder: it runs the same in Node and in a browser. It exists to generate and
// check the shared test vectors (docs/protocol-vectors.json) that the iOS and Android implementations
// both check; the web app doesn't speak this protocol.
// The imports carry ".ts" because write.mjs runs these files with Node directly.

export const VERSION = 1
export const SERVICE_TYPE = '_babymonitor._tcp'
export const MAGIC = new Uint8Array([0x42, 0x4d, 0x4e, 0x31]) // "BMN1"
export const NONCE_SIZE = 16
export const KEY_SIZE = 32
export const TAG_SIZE = 16
export const MAX_FRAME = 1 << 20
export const LINK_PREFIX = 'babymonitor://home#'
export const LULLABIES = ['brahms', 'twinkle', 'moonlight', 'noise'] as const

const utf8 = (s: string) => new TextEncoder().encode(s)
export const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

// MARK: House key, link and Bonjour name

export function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4)
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
}

export function link(key: Uint8Array): string {
  return LINK_PREFIX + base64url(key)
}

// The house key in a scanned or pasted link, or null. Whitespace around it is allowed; the scheme and the
// host are compared without case. The key is exactly 32 bytes in unpadded base64url.
export function keyFromLink(text: string): Uint8Array | null {
  const match = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/([^/?#]*)[^#]*#(.*)$/s.exec(text.trim())
  if (!match || match[1].toLowerCase() !== 'babymonitor' || match[2].toLowerCase() !== 'home') return null
  const key = fromBase64url(match[3])
  return key && key.length === KEY_SIZE ? key : null
}

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data as BufferSource))
}

// `bm-` and the first 8 bytes of HMAC-SHA256(key, "service") in lowercase hex.
export async function serviceName(key: Uint8Array): Promise<string> {
  return 'bm-' + hex((await hmac(key, utf8('service'))).slice(0, 8))
}

// MARK: Channel

export function preamble(nonce: Uint8Array): Uint8Array {
  if (nonce.length !== NONCE_SIZE) throw new Error('16-byte nonce')
  return concat(MAGIC, nonce)
}

async function hkdf(key: Uint8Array, salt: Uint8Array, info: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key as BufferSource, 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: utf8(info) },
    k,
    KEY_SIZE * 8,
  )
  return new Uint8Array(bits)
}

// Salt = viewer nonce ‖ camera nonce, one key per direction.
export async function sessionKeys(house: Uint8Array, viewerNonce: Uint8Array, cameraNonce: Uint8Array) {
  const salt = concat(viewerNonce, cameraNonce)
  return {
    cameraToViewer: await hkdf(house, salt, 'bm1 camera-to-viewer'),
    viewerToCamera: await hkdf(house, salt, 'bm1 viewer-to-camera'),
  }
}

// 4 zero bytes and the 8-byte big-endian counter.
function nonce(counter: bigint): Uint8Array {
  const out = new Uint8Array(12)
  new DataView(out.buffer).setBigUint64(4, counter)
  return out
}

// AES-256-GCM, no associated data: the ciphertext followed by the 16-byte tag.
export async function seal(key: Uint8Array, counter: bigint, plaintext: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key as BufferSource, 'AES-GCM', false, ['encrypt'])
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce(counter) as BufferSource }, k, plaintext as BufferSource)
  return new Uint8Array(sealed)
}

export async function open(key: Uint8Array, counter: bigint, sealed: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key as BufferSource, 'AES-GCM', false, ['decrypt'])
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce(counter) as BufferSource }, k, sealed as BufferSource)
  return new Uint8Array(plain)
}

// A 4-byte big-endian length, then the payload.
export function frame(payload: Uint8Array): Uint8Array {
  if (payload.length > MAX_FRAME) throw new Error('frame too large')
  const out = new Uint8Array(4 + payload.length)
  new DataView(out.buffer).setUint32(0, payload.length)
  out.set(payload, 4)
  return out
}

// MARK: Messages

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

// Canonical JSON: keys sorted, no whitespace, no escaped slashes, non-ASCII as UTF-8. Every implementation
// writes messages this way, so the vectors can pin the exact bytes; readers accept any valid JSON.
export function canonical(value: Json): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort()
    return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}'
  }
  return JSON.stringify(value)
}

export class Malformed extends Error {}

// Reads a message and writes it back in canonical form, with optional fields as the reader understands
// them. Returns null for an unknown type (ignored), throws Malformed for anything a reader must ignore as
// broken: not a JSON object, no `t`, a missing required field or a field of the wrong type.
export function normalize(text: string): string | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Malformed()
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Malformed()
  const o = parsed as Record<string, unknown>
  const bad = (): never => {
    throw new Malformed()
  }
  const str = (k: string) => (typeof o[k] === 'string' ? (o[k] as string) : bad())
  const bool = (k: string) => (typeof o[k] === 'boolean' ? (o[k] as boolean) : bad())
  const int = (k: string) => (typeof o[k] === 'number' && Number.isInteger(o[k]) ? (o[k] as number) : bad())
  // Missing or null: absent. Anything other than a string: malformed.
  const optStr = (k: string) => (o[k] === undefined || o[k] === null ? undefined : str(k))
  const optBool = (k: string) => (o[k] === undefined || o[k] === null ? undefined : bool(k))
  const optInt = (k: string) => (o[k] === undefined || o[k] === null ? undefined : int(k))
  const t = str('t')
  const out: Record<string, Json> = { t }
  const put = (k: string, v: Json | undefined) => {
    if (v !== undefined) out[k] = v
  }
  switch (t) {
    case 'hello': {
      const role = str('role')
      if (role !== 'camera' && role !== 'viewer') bad()
      put('role', role)
      put('id', str('id'))
      put('v', int('v'))
      break
    }
    case 'offer':
    case 'answer':
      put('sdp', str('sdp'))
      break
    case 'candidate': {
      const line = int('line')
      if (line < -(2 ** 31) || line >= 2 ** 31) bad()
      put('sdp', str('sdp'))
      put('line', line)
      put('mid', optStr('mid'))
      break
    }
    case 'heartbeat':
      put('streaming', bool('streaming'))
      put('video', optBool('video') ?? true)
      put('viewers', int('viewers'))
      put('night', bool('night'))
      put('reason', optStr('reason'))
      put('cause', optStr('cause'))
      put('lullaby', optStr('lullaby'))
      {
        const battery = optInt('battery')
        if (battery !== undefined && (battery < 0 || battery > 100)) bad()
        put('battery', battery)
      }
      put('charging', optBool('charging'))
      // An unknown thermal code is kept as is: the reader treats it as unknown, not as broken.
      put('thermal', optStr('thermal'))
      break
    case 'night':
      put('on', bool('on'))
      break
    case 'lullaby':
      put('id', optStr('id'))
      break
    case 'photo': {
      const jpg = optStr('jpg')
      if (jpg !== undefined && !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(jpg)) bad()
      put('jpg', jpg)
      break
    }
    case 'bye':
      break
    default:
      return null
  }
  return canonical(out)
}

// MARK: Local network

function ipv4(address: string): number[] | null {
  const parts = address.split('.')
  if (parts.length !== 4 || !parts.every((p) => /^(0|[1-9][0-9]{0,2})$/.test(p))) return null
  const bytes = parts.map(Number)
  return bytes.every((b) => b <= 255) ? bytes : null
}

function ipv6(address: string): number[] | null {
  const halves = address.split('::')
  if (halves.length > 2) return null
  const groups = (s: string) => (s === '' ? [] : s.split(':'))
  const head = groups(halves[0])
  const tail = halves.length === 2 ? groups(halves[1]) : []
  if (![...head, ...tail].every((g) => /^[0-9a-fA-F]{1,4}$/.test(g))) return null
  const missing = 8 - head.length - tail.length
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null
  return [...head, ...Array(missing).fill('0'), ...tail].map((g) => parseInt(g, 16))
}

// Private IPv4 (10/8, 172.16/12, 192.168/16), link-local 169.254/16, IPv6 fe80::/10 and fc00::/7 (an
// `%zone` suffix is ignored), and `.local` names. Nothing else: no loopback, public, CGNAT or mapped IPv4.
export function isLocal(host: string): boolean {
  const address = host.split('%')[0]
  if (/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.local$/i.test(address)) return true
  const v4 = ipv4(address)
  if (v4) {
    const [a, b] = v4
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)
  }
  const v6 = ipv6(address)
  if (v6) return (v6[0] & 0xffc0) === 0xfe80 || (v6[0] & 0xfe00) === 0xfc00
  return false
}

// `candidate:<foundation> <component> <protocol> <priority> <address> <port> typ <type> …`, with or
// without a leading `a=`: only `host` candidates with a local address.
export function isAllowedCandidate(line: string): boolean {
  let text = line.trim()
  if (text.startsWith('a=')) text = text.slice(2)
  if (!text.startsWith('candidate:')) return false
  const f = text.split(' ')
  return f.length >= 8 && f[6] === 'typ' && f[7] === 'host' && isLocal(f[4])
}
