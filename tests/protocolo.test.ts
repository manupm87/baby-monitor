import { test, expect } from 'vitest'
import { clearHello, frame, houseKey, open, parseLink, seal, sessionKeys } from '../scripts/protocolo/reference'
import { buildVectors } from '../scripts/protocolo/vectors'
import vectors from '../docs/protocolo-apps-vectores.json'

// Valores de comprobación del protocolo v1, calculados aparte (Node, WebCrypto).
const CODE = 'abcdefghjkmnpqrstuvw'
const HOUSE_KEY = '9c7a840c21ea123cbde2027ce3cb4db8be0a65257f7a30a1935d7bb7db0abb07'
const C2S = 'c5e6d0b2091654678623d7289bc0eeaf3529838b572a417c05ed3fa22b34cffd'
const S2C = 'ac14b914632cbd941e6de6f875dd2434301903c5398d644ac4f86a1b4873a2df'
const HELLO = '{"t":"hola","papel":"espectador","id":"0123456789abcdef","v":1,"so":"ios"}'

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
const counting = (from: number) => Uint8Array.from({ length: 32 }, (_, i) => from + i)
const utf8 = (s: string) => new TextEncoder().encode(s)

async function keys() {
  return sessionKeys(await houseKey(CODE), counting(0x00), counting(0x20))
}

test('clave de casa del código de comprobación', async () => {
  expect(hex(await houseKey(CODE))).toBe(HOUSE_KEY)
})

test('claves de sesión con los azares 00…1f y 20…3f', async () => {
  const { c2s, s2c } = await keys()
  expect(hex(c2s)).toBe(C2S)
  expect(hex(s2c)).toBe(S2C)
})

test('el primer hola de quien llama, sellado y en su marco', async () => {
  const { c2s } = await keys()
  const sealed = await seal(c2s, 0n, utf8(HELLO))
  expect(sealed.length).toBe(90)
  expect(hex(sealed).endsWith('c11fa5e23dcf09')).toBe(true)
  const framed = frame(sealed)
  expect(framed.length).toBe(94)
  expect(hex(framed).startsWith('0000005a9039beda')).toBe(true)
  expect(new TextDecoder().decode(await open(c2s, 0n, framed.subarray(4)))).toBe(HELLO)
})

test('open rechaza otro contador, la clave del otro sentido y un byte cambiado', async () => {
  const { c2s, s2c } = await keys()
  const sealed = await seal(c2s, 0n, utf8(HELLO))
  await expect(open(c2s, 1n, sealed)).rejects.toThrow()
  await expect(open(s2c, 0n, sealed)).rejects.toThrow()
  const tampered = sealed.slice()
  tampered[10] ^= 0x01
  await expect(open(c2s, 0n, tampered)).rejects.toThrow()
})

test('saludo en claro: DTLB, versión 1 y el azar; marco con la longitud delante', () => {
  expect(hex(clearHello(counting(0)))).toBe('44544c4201' + hex(counting(0)))
  expect(() => clearHello(new Uint8Array(31))).toThrow()
  expect(hex(frame(new Uint8Array([7, 8])))).toBe('000000020708')
  expect(frame(new Uint8Array(65_536)).length).toBe(65_540)
  expect(() => frame(new Uint8Array(65_537))).toThrow()
})

test('parseLink: enlace, fragmento o código solo; versión y pista', () => {
  const link = `https://example.invalid/app#casa=${CODE}&v=1&en=192.168.1.20:48612`
  expect(parseLink(` ${link}\n`)).toEqual({ code: CODE, hint: { host: '192.168.1.20', port: 48612 } })
  expect(parseLink(CODE)).toEqual({ code: CODE, hint: null })
  expect(parseLink(`casa=${CODE}`)).toEqual({ code: CODE, hint: null })
  expect(parseLink(`#casa=${CODE}&v=2`)).toEqual({ error: 'newerVersion' })
  expect(parseLink(`https://example.invalid/app?casa=${CODE}`)).toEqual({ error: 'invalid' })
  expect(parseLink(`#casa=${CODE}&en=8.8.8.8:1`)).toEqual({ code: CODE, hint: null })
  // Sin "#", el texto solo vale como fragmento si no parece una dirección (sin "?" ni "/").
  expect(parseLink(`https://example.invalid/app?modo=ver&casa=${CODE}`)).toEqual({ error: 'invalid' })
  expect(parseLink('https://example.invalid/app')).toEqual({ error: 'invalid' })
  expect(parseLink(`casa=${CODE}&en=192.168.1.20:48612`)).toEqual({ code: CODE, hint: { host: '192.168.1.20', port: 48612 } })
  // `v`: de 1 a 9 cifras decimales.
  expect(parseLink(`#casa=${CODE}&v=999999999`)).toEqual({ error: 'newerVersion' })
  expect(parseLink(`#casa=${CODE}&v=1000000000`)).toEqual({ error: 'invalid' })
  expect(parseLink(`#casa=${CODE}&v=01`)).toEqual({ error: 'invalid' })
})

test('el último contador usable es 2^64 − 2', async () => {
  const { c2s } = await keys()
  const last = (1n << 64n) - 2n
  const sealed = await seal(c2s, last, utf8(HELLO))
  expect(new TextDecoder().decode(await open(c2s, last, sealed))).toBe(HELLO)
  await expect(seal(c2s, last + 1n, utf8(HELLO))).rejects.toThrow()
  await expect(seal(c2s, -1n, utf8(HELLO))).rejects.toThrow()
})

test('los vectores del repositorio son los que da la referencia (si no, npm run protocolo:vectores)', async () => {
  expect(vectors).toEqual(await buildVectors())
})
