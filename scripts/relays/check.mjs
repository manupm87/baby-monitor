// Comprueba de verdad que cada relé de src/relays.ts sirve para emparejar: dos navegadores aislados
// (sin nada compartido, como dos dispositivos) abren scripts/relays/index.html y se unen a una sala
// nueva usando solo ese relé, con el mismo código de la web (joinHouse). Sirve si los dos reciben el
// saludo del otro antes de TIMEOUT_MS.
//
//   npm run relays:check            los relés de la lista
//   npm run relays:check -- --todos también los de la librería (para renovar la lista)
//
// Sale con código 1 si los relés sanos de la lista son menos que MIN_HEALTHY (src/relays.ts).
import { createServer } from 'vite'
import { chromium } from '@playwright/test'
import { defaultRelayUrls } from '@trystero-p2p/nostr'
import { fileURLToPath } from 'node:url'
import { MIN_HEALTHY, RELAYS } from '../../src/relays.ts'

const TIMEOUT_MS = 25_000
const PARALLEL = 6

const all = process.argv.includes('--todos')
const candidates = all ? [...RELAYS, ...defaultRelayUrls.filter((u) => !RELAYS.includes(u))] : [...RELAYS]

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
async function side(url, room, role) {
  const context = await browser.newContext()
  try {
    const page = await context.newPage()
    await page.goto(base)
    await page.waitForFunction(() => typeof window.probe === 'function')
    return await page.evaluate(([u, c, r, t]) => window.probe(u, c, r, t), [url, room, role, TIMEOUT_MS])
  } finally {
    await context.close()
  }
}

async function check(url) {
  const room = code()
  try {
    const [a, b] = await Promise.all([side(url, room, 'camera'), side(url, room, 'viewer')])
    return { url, ok: true, ms: Math.max(a, b) }
  } catch {
    return { url, ok: false, ms: null }
  }
}

const results = []
const queue = [...candidates]
await Promise.all(
  Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
    for (let url = queue.shift(); url; url = queue.shift()) results.push(await check(url))
  }),
)
await browser.close()
await server.close()

const order = new Map(candidates.map((u, i) => [u, i]))
results.sort((x, y) => order.get(x.url) - order.get(y.url))
const width = Math.max(...candidates.map((u) => u.length))
console.log(`${'relé'.padEnd(width)}  sirve  tiempo   en la lista`)
for (const r of results) {
  const time = r.ok ? `${(r.ms / 1000).toFixed(1)} s` : '-'
  console.log(`${r.url.padEnd(width)}  ${(r.ok ? 'sí' : 'no').padEnd(5)}  ${time.padEnd(7)}  ${RELAYS.includes(r.url) ? 'sí' : 'no'}`)
}
const healthy = results.filter((r) => r.ok && RELAYS.includes(r.url)).length
console.log(`\nRelés sanos de la lista: ${healthy} de ${RELAYS.length} (mínimo ${MIN_HEALTHY}).`)
if (healthy < MIN_HEALTHY) {
  console.log('Por debajo del mínimo: hay que renovar la lista (npm run relays:check -- --todos).')
  process.exit(1)
}
