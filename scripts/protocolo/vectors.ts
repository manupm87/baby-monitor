// Vectores de prueba del protocolo v1: con azares fijos, siempre el mismo resultado. Los escribe
// write.mjs en docs/protocolo-apps-vectores.json; las apps se comprueban contra ese archivo.
import { clearHello, frame, houseKey, parseLink, seal, sessionKeys, type AddressHint } from './reference.ts'

export type Vectors = {
  version: number
  houseKey: { code: string; key: string }[]
  sessionKeys: { houseKey: string; clientNonce: string; serverNonce: string; c2s: string; s2c: string }[]
  frames: { key: string; counter: number; plaintext: string; frame: string }[]
  handshake: {
    code: string
    clientNonce: string
    serverNonce: string
    clientHello: string
    serverHello: string
    bytesClientToServer: string
    bytesServerToClient: string
  }
  links: { text: string; code: string; hint: AddressHint | null }[]
  badLinks: { text: string; error: 'invalid' | 'newerVersion' }[]
}

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
const utf8 = (s: string) => new TextEncoder().encode(s)
const concat = (...parts: Uint8Array[]) => new Uint8Array(parts.flatMap((p) => [...p]))
// 32 bytes: from, from+1, … (módulo 256).
const counting = (from: number) => Uint8Array.from({ length: 32 }, (_, i) => (from + i) & 0xff)
const repeated = (byte: number) => new Uint8Array(32).fill(byte)

const CODES = ['abcdefghjkmnpqrstuvw', '23456789abcdefghjkmn', 'zyxwvutsrqpnmkjhgfed']
const BASE = 'https://example.invalid/app'

// Mensajes del saludo: un espectador (quien llama) y una cámara emitiendo (quien escucha).
const CLIENT_HELLO = '{"t":"hola","papel":"espectador","id":"0123456789abcdef","v":1,"so":"ios"}'
const SERVER_HELLO = '{"t":"hola","papel":"camara","id":"fedcba9876543210","v":1,"so":"ios","emitiendo":true}'

export async function buildVectors(): Promise<Vectors> {
  const houseKeys = await Promise.all(CODES.map(async (code) => ({ code, key: hex(await houseKey(code)) })))

  const keySets: [Uint8Array, Uint8Array, Uint8Array][] = [
    [await houseKey(CODES[0]), counting(0x00), counting(0x20)],
    [await houseKey(CODES[1]), repeated(0xff), counting(0xe0)],
  ]
  const sessions = await Promise.all(keySets.map(([house, cn, sn]) => sessionKeys(house, cn, sn)))
  const sessionVectors = keySets.map(([house, cn, sn], i) => ({
    houseKey: hex(house),
    clientNonce: hex(cn),
    serverNonce: hex(sn),
    c2s: hex(sessions[i].c2s),
    s2c: hex(sessions[i].s2c),
  }))

  const { c2s, s2c } = sessions[0]
  const frameInputs: [Uint8Array, bigint, string][] = [
    [c2s, 0n, CLIENT_HELLO],
    [s2c, 1n, '{"t":"oferta","sdp":"v=0\\r\\ns=-\\r\\n"}'],
    [c2s, 2n, '{"t":"respuesta","sdp":"v=0\\r\\ns=cámara\\r\\n"}'],
    [sessions[1].s2c, 4_294_967_296n, '{"t":"lleno"}'],
  ]
  const frames = await Promise.all(
    frameInputs.map(async ([key, counter, text]) => ({
      key: hex(key),
      counter: Number(counter),
      plaintext: hex(utf8(text)),
      frame: hex(frame(await seal(key, counter, utf8(text)))),
    })),
  )

  // Cada lado: su saludo en claro y su hola cifrado con el contador 0 de su sentido.
  const [clientNonce, serverNonce] = [keySets[0][1], keySets[0][2]]
  const handshake = {
    code: CODES[0],
    clientNonce: hex(clientNonce),
    serverNonce: hex(serverNonce),
    clientHello: CLIENT_HELLO,
    serverHello: SERVER_HELLO,
    bytesClientToServer: hex(concat(frame(clearHello(clientNonce)), frame(await seal(c2s, 0n, utf8(CLIENT_HELLO))))),
    bytesServerToClient: hex(concat(frame(clearHello(serverNonce)), frame(await seal(s2c, 0n, utf8(SERVER_HELLO))))),
  }

  const code = CODES[0]
  const linkTexts = [
    `${BASE}#casa=${code}&v=1&en=192.168.1.20:48612`, // el enlace entero
    `  ${BASE}#casa=${code}&v=1&en=10.0.0.7:50123\n`, // espacios alrededor
    `#casa=${code}&v=1`, // solo el fragmento, con "#"
    `casa=${code}&v=1`, // solo el fragmento, sin "#"
    `casa=${code}&v=1&en=192.168.1.20:48612`, // solo el fragmento, sin "#", con la pista
    code, // el código solo
    `${BASE}#casa=${code}`, // sin v: vale como 1
    `${BASE}#v=1&en=172.16.4.2:48612&casa=${code}`, // los parámetros en cualquier orden
    `${BASE}#casa=${code}&modo=ver`, // parámetros desconocidos: se ignoran (el enlace de la web)
    `${BASE}#casa=${code}&v=1&en=8.8.8.8:1`, // dirección pública: sin pista
    `${BASE}#casa=${code}&v=1&en=192.168.1.20`, // sin puerto: sin pista
    `${BASE}#casa=${code}&v=1&en=192.168.1.20:0`, // puerto 0: sin pista
    `${BASE}#casa=${code}&v=1&en=192.168.1.20:65536`, // puerto fuera de rango: sin pista
    `${BASE}#casa=${code}&v=1&en=fe80::1:48612`, // no es IPv4: sin pista
  ]
  const badLinkTexts = [
    `${BASE}#casa=${code}&v=2`, // versión más nueva
    `${BASE}#casa=${code}&v=2&en=192.168.1.20:48612`,
    `${BASE}?casa=${code}`, // el código en la consulta, no en el fragmento
    `${BASE}?modo=ver&casa=${code}`, // también con otro parámetro delante
    BASE, // sin fragmento
    `${BASE}#casa=${code.slice(0, 19)}&v=1`, // 19 caracteres
    `${BASE}#casa=${code}a&v=1`, // 21 caracteres
    `${BASE}#casa=abcdefghjkmnpqrstuv0&v=1`, // carácter prohibido (0)
    `${BASE}#casa=ABCDEFGHJKMNPQRSTUVW&v=1`, // mayúsculas
    `${BASE}#casa=${code}&v=0`, // versión que no existe
    `${BASE}#casa=${code}&v=uno`,
    `${BASE}#v=1`, // sin código
    '',
  ]
  const links = linkTexts.map((text) => {
    const r = parseLink(text)
    if ('error' in r) throw new Error(`enlace que debería valer: ${JSON.stringify(text)}`)
    return { text, code: r.code, hint: r.hint }
  })
  const badLinks = badLinkTexts.map((text) => {
    const r = parseLink(text)
    if (!('error' in r)) throw new Error(`enlace que no debería valer: ${JSON.stringify(text)}`)
    return { text, error: r.error }
  })

  return { version: 1, houseKey: houseKeys, sessionKeys: sessionVectors, frames, handshake, links, badLinks }
}
