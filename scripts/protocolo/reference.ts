// Implementación de referencia del protocolo entre apps, versión 1 (docs/protocolo-apps.md).
// Solo crypto.subtle y TextEncoder: corre igual en Node y en el navegador. Sirve para generar y
// comprobar los vectores (docs/protocolo-apps-vectores.json), no la usa la web.
// Los imports llevan ".ts" porque write.mjs la ejecuta con Node directamente.
import { isValidCode } from '../../src/house.ts'
import { isPrivateAddress } from '../../src/lan.ts'

export const MAGIC = new Uint8Array([0x44, 0x54, 0x4c, 0x42]) // "DTLB"
export const VERSION = 1
export const NONCE_LENGTH = 32
export const MAX_PAYLOAD = 65_536
// Datos asociados de AES-GCM: la marca y la versión.
const AAD = new Uint8Array([...MAGIC, VERSION])
const SALT = 'dtl-babymon/v1'

const utf8 = (s: string) => new TextEncoder().encode(s)

// HKDF-SHA256 con salida de 32 bytes.
async function hkdf(material: Uint8Array, salt: Uint8Array, info: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', material as BufferSource, 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: utf8(info) },
    key,
    256,
  )
  return new Uint8Array(bits)
}

export function houseKey(code: string): Promise<Uint8Array> {
  return hkdf(utf8(code), utf8(SALT), 'house-key')
}

// El azar de quien llama siempre va primero en la sal; cada sentido tiene su clave.
export async function sessionKeys(
  house: Uint8Array,
  clientNonce: Uint8Array,
  serverNonce: Uint8Array,
): Promise<{ c2s: Uint8Array; s2c: Uint8Array }> {
  if (clientNonce.length !== NONCE_LENGTH || serverNonce.length !== NONCE_LENGTH) throw new Error('azar de 32 bytes')
  const salt = new Uint8Array([...clientNonce, ...serverNonce])
  return { c2s: await hkdf(house, salt, 'c2s'), s2c: await hkdf(house, salt, 's2c') }
}

// Carga del saludo en claro: marca, versión y 32 bytes al azar (37 bytes).
export function clearHello(nonce: Uint8Array): Uint8Array {
  if (nonce.length !== NONCE_LENGTH) throw new Error('azar de 32 bytes')
  return new Uint8Array([...MAGIC, VERSION, ...nonce])
}

// Longitud de la carga en 4 bytes (sin signo, orden de red) y la carga.
export function frame(payload: Uint8Array): Uint8Array {
  if (payload.length > MAX_PAYLOAD) throw new Error('carga demasiado grande')
  const out = new Uint8Array(4 + payload.length)
  new DataView(out.buffer).setUint32(0, payload.length)
  out.set(payload, 4)
  return out
}

// El último contador que se usa es 2^64 − 2: quien necesitaría 2^64 − 1 cierra la conexión.
export const LAST_COUNTER = (1n << 64n) - 2n

// Nonce de 12 bytes: 4 a cero y el contador en 8 bytes, orden de red.
function nonceFor(counter: bigint): Uint8Array {
  if (counter < 0n || counter > LAST_COUNTER) throw new Error('contador fuera de rango')
  const nonce = new Uint8Array(12)
  new DataView(nonce.buffer).setBigUint64(4, counter)
  return nonce
}

function aesKey(key: Uint8Array, use: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', key as BufferSource, 'AES-GCM', false, [use])
}

// Texto cifrado seguido de la etiqueta de 16 bytes.
export async function seal(key: Uint8Array, counter: bigint, plaintext: Uint8Array): Promise<Uint8Array> {
  const params = { name: 'AES-GCM', iv: nonceFor(counter) as BufferSource, additionalData: AAD, tagLength: 128 }
  return new Uint8Array(await crypto.subtle.encrypt(params, await aesKey(key, 'encrypt'), plaintext as BufferSource))
}

// Rechaza (lanza) si el mensaje no es auténtico con esta clave y este contador.
export async function open(key: Uint8Array, counter: bigint, sealed: Uint8Array): Promise<Uint8Array> {
  const params = { name: 'AES-GCM', iv: nonceFor(counter) as BufferSource, additionalData: AAD, tagLength: 128 }
  return new Uint8Array(await crypto.subtle.decrypt(params, await aesKey(key, 'decrypt'), sealed as BufferSource))
}

// Enlace del QR: `<base>#casa=<código>&v=1&en=<IPv4>:<puerto>`. También el fragmento solo (con o sin
// "#") o el código solo; espacio en blanco alrededor ignorado. Nunca de la consulta (`?casa=`): sin
// "#", el texto entero solo vale como fragmento si no lleva "?", "/" ni ":".
export type AddressHint = { host: string; port: number }
export type LinkResult = { code: string; hint: AddressHint | null } | { error: 'invalid' | 'newerVersion' }

export function parseLink(text: string): LinkResult {
  const trimmed = text.trim()
  const hashAt = trimmed.indexOf('#')
  if (hashAt < 0 && isValidCode(trimmed)) return { code: trimmed, hint: null }
  if (hashAt < 0 && /[?/:]/.test(trimmed)) return { error: 'invalid' }
  const fragment = hashAt >= 0 ? trimmed.slice(hashAt + 1) : trimmed
  // Parámetros sin decodificar; si uno se repite, vale el primero.
  const params = new Map<string, string>()
  for (const part of fragment.split('&')) {
    const eq = part.indexOf('=')
    if (eq < 0) continue
    const name = part.slice(0, eq)
    if (!params.has(name)) params.set(name, part.slice(eq + 1))
  }
  // `v`: de 1 a 9 cifras decimales, sin ceros delante.
  const v = params.get('v') ?? '1'
  if (!/^[1-9]\d{0,8}$/.test(v)) return { error: 'invalid' }
  if (Number(v) > VERSION) return { error: 'newerVersion' }
  const code = params.get('casa')
  if (!isValidCode(code)) return { error: 'invalid' }
  return { code, hint: parseHint(params.get('en')) }
}

// `<IPv4 privada>:<puerto 1–65535>`, en decimal y sin ceros delante; cualquier otra cosa es "sin
// pista", no un enlace malo.
const OCTET = '(?:0|[1-9]\\d{0,2})'
const HINT = new RegExp(`^(${OCTET}(?:\\.${OCTET}){3}):([1-9]\\d{0,4})$`)

function parseHint(en: string | undefined): AddressHint | null {
  const m = en?.match(HINT)
  if (!m) return null
  const port = Number(m[2])
  if (port > 65_535 || !isPrivateAddress(m[1])) return null
  return { host: m[1], port }
}
