// Escribe docs/protocolo-apps-vectores.json con la implementación de referencia (vectors.ts).
//
//   npm run protocolo:vectores
//
// Antes de escribir comprueba los valores de comprobación del protocolo v1, calculados aparte. Si no
// salen, no escribe nada y sale con código 1: las dos apps confían en ese archivo.
// Es .mjs porque el proyecto no tiene los tipos de Node; Node ejecuta los .ts quitando los tipos, así
// que hace falta Node 22.18 o posterior.
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildVectors } from './vectors.ts'

const OUT = fileURLToPath(new URL('../../docs/protocolo-apps-vectores.json', import.meta.url))

const CHECKS = {
  code: 'abcdefghjkmnpqrstuvw',
  houseKey: '9c7a840c21ea123cbde2027ce3cb4db8be0a65257f7a30a1935d7bb7db0abb07',
  clientNonce: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
  serverNonce: '202122232425262728292a2b2c2d2e2f303132333435363738393a3b3c3d3e3f',
  c2s: 'c5e6d0b2091654678623d7289bc0eeaf3529838b572a417c05ed3fa22b34cffd',
  s2c: 'ac14b914632cbd941e6de6f875dd2434301903c5398d644ac4f86a1b4873a2df',
  hello: '{"t":"hola","papel":"espectador","id":"0123456789abcdef","v":1,"so":"ios"}',
}

const v = await buildVectors()
const failures = []
const check = (what, ok) => ok || failures.push(what)

const hk = v.houseKey.find((h) => h.code === CHECKS.code)
check('clave de casa', hk?.key === CHECKS.houseKey)
const sk = v.sessionKeys.find((s) => s.clientNonce === CHECKS.clientNonce && s.serverNonce === CHECKS.serverNonce)
check('claves de sesión: houseKey', sk?.houseKey === CHECKS.houseKey)
check('claves de sesión: c2s', sk?.c2s === CHECKS.c2s)
check('claves de sesión: s2c', sk?.s2c === CHECKS.s2c)
const helloHex = Buffer.from(CHECKS.hello, 'utf8').toString('hex')
check('el hola mide 74 bytes', helloHex.length === 148)
const fr = v.frames.find((f) => f.counter === 0 && f.key === CHECKS.c2s && f.plaintext === helloHex)
check('marco del hola: 94 bytes', fr?.frame.length === 188)
check('marco del hola: cabecera y comienzo', fr?.frame.startsWith('0000005a9039beda'))
check('marco del hola: final', fr?.frame.endsWith('c11fa5e23dcf09'))
check('saludo: empieza por el saludo en claro', v.handshake.bytesClientToServer.startsWith('0000002544544c4201' + CHECKS.clientNonce))
check('saludo: sigue el marco del hola', v.handshake.bytesClientToServer.endsWith(fr?.frame ?? '-'))

if (failures.length > 0) {
  console.error('Los valores de comprobación no salen; no se escribe nada:')
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}

writeFileSync(OUT, JSON.stringify(v, null, 2) + '\n')
console.log(`Escrito ${OUT}`)
