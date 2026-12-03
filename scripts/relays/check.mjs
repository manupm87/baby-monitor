// Comprueba de verdad que cada relé de src/relays.ts sirve para emparejar: dos navegadores aislados
// (sin nada compartido, como dos dispositivos) abren scripts/relays/index.html y se unen a una sala
// nueva usando solo ese relé, con el mismo código de la web (joinHouse). Sirve si los dos reciben el
// saludo del otro antes de TIMEOUT_MS. Igual con los rastreadores de la vía de reserva (TRACKERS), con
// la cámara pasiva como en la web.
//
//   npm run relays:check            los relés y rastreadores de la lista
//   npm run relays:check -- --todos también los de la librería (para renovar la lista)
//
// Sale con código 1 si los relés Nostr sanos de la lista son menos que MIN_HEALTHY (src/relays.ts).
// Los rastreadores se enseñan pero no cuentan para el código de salida: son solo la reserva.
import { createServer } from 'vite'
import { chromium } from '@playwright/test'
import { defaultRelayUrls as nostrDefaults } from '@trystero-p2p/nostr'
import { defaultRelayUrls as torrentDefaults } from '@trystero-p2p/torrent'
import { fileURLToPath } from 'node:url'
import { MIN_HEALTHY, RELAYS, TRACKERS } from '../../src/relays.ts'

const TIMEOUT_MS = 25_000
const PARALLEL = 6

const all = process.argv.includes('--todos')
const withExtra = (listed, extra) => [...listed, ...(all ? extra.filter((u) => !listed.includes(u)) : [])]
const candidates = [
  ...withExtra(RELAYS, nostrDefaults).map((url) => ({ kind: 'nostr', url, listed: RELAYS.includes(url) })),
  ...withExtra(TRACKERS, torrentDefaults).map((url) => ({ kind: 'torrent', url, listed: TRACKERS.includes(url) })),
]

const server = await createServer({
  root: fileURLToPath(new URL('.', import.meta.url)),
  configFile: false,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls.local[0]

// Las mismas opciones que las pruebas e2e: direcciones IP reales, cámara y micrófono falsos.
const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--disable-features=WebRtcHideLocalIpsWithMdns'],
})

const code = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('')

// Un lado: un contexto propio (ni almacenamiento ni identidad compartidos con el otro lado).
async function side(c, room, role) {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await page.goto(base)
    await page.waitForFunction(() => typeof window.probe === 'function')
    return await page.evaluate(([k, u, r, ro, t]) => window.probe(k, u, r, ro, t), [c.kind, c.url, room, role, TIMEOUT_MS])
  } finally {
    await context.close()
  }
}

async function check(c) {
  const room = code()
  try {
    const [a, b] = await Promise.all([side(c, room, 'camera'), side(c, room, 'viewer')])
    return { ...c, ok: true, ms: Math.max(a, b) }
  } catch {
    return { ...c, ok: false, ms: null }
  }
}

const results = []
const queue = [...candidates]
await Promise.all(
  Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
    for (let c = queue.shift(); c; c = queue.shift()) results.push(await check(c))
  }),
)
await browser.close()
await server.close()

const order = new Map(candidates.map((c, i) => [c.url, i]))
results.sort((x, y) => order.get(x.url) - order.get(y.url))
const width = Math.max(...candidates.map((c) => c.url.length))
console.log(`${'relé'.padEnd(width)}  vía      sirve  tiempo   en la lista`)
for (const r of results) {
  const time = r.ok ? `${(r.ms / 1000).toFixed(1)} s` : '-'
  const via = r.kind === 'nostr' ? 'nostr' : 'reserva'
  console.log(`${r.url.padEnd(width)}  ${via.padEnd(7)}  ${(r.ok ? 'sí' : 'no').padEnd(5)}  ${time.padEnd(7)}  ${r.listed ? 'sí' : 'no'}`)
}
const healthy = results.filter((r) => r.ok && r.listed && r.kind === 'nostr').length
const spare = results.filter((r) => r.ok && r.listed && r.kind === 'torrent').length
console.log(`\nRelés Nostr sanos de la lista: ${healthy} de ${RELAYS.length} (mínimo ${MIN_HEALTHY}).`)
console.log(`Rastreadores de reserva sanos: ${spare} de ${TRACKERS.length}.`)
if (healthy < MIN_HEALTHY) {
  console.log('Por debajo del mínimo: hay que renovar la lista (npm run relays:check -- --todos).')
  process.exit(1)
}
