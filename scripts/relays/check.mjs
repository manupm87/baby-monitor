// Checks for real that each relay in src/relays.ts works for pairing: two isolated browsers (sharing
// nothing, like two devices) open scripts/relays/index.html and join a new room using only that relay,
// with the same code as the web app (joinHouse). It works if both receive the other's hello before
// TIMEOUT_MS. The same with the trackers of the fallback route (TRACKERS), with the camera passive as in
// the web app.
//
//   npm run relays:check            the relays and trackers in the list
//   npm run relays:check -- --all   also the library's own (to renew the list)
//
// Exits with code 1 if the healthy Nostr relays in the list are fewer than MIN_HEALTHY (src/relays.ts).
// Trackers are shown but don't count towards the exit code: they are only the fallback.
import { createServer } from 'vite'
import { chromium } from '@playwright/test'
import { defaultRelayUrls as nostrDefaults } from '@trystero-p2p/nostr'
import { defaultRelayUrls as torrentDefaults } from '@trystero-p2p/torrent'
import { fileURLToPath } from 'node:url'
import { MIN_HEALTHY, RELAYS, TRACKERS } from '../../src/relays.ts'

const TIMEOUT_MS = 25_000
const PARALLEL = 6

const all = process.argv.includes('--all')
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

// The same options as the e2e tests: real IP addresses, fake camera and microphone.
const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--disable-features=WebRtcHideLocalIpsWithMdns'],
})

const code = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('')

// One side: its own context (no storage or identity shared with the other side).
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
console.log(`${'relay'.padEnd(width)}  route     works  time     listed`)
for (const r of results) {
  const time = r.ok ? `${(r.ms / 1000).toFixed(1)} s` : '-'
  const route = r.kind === 'nostr' ? 'nostr' : 'fallback'
  console.log(`${r.url.padEnd(width)}  ${route.padEnd(8)}  ${(r.ok ? 'yes' : 'no').padEnd(5)}  ${time.padEnd(7)}  ${r.listed ? 'yes' : 'no'}`)
}
const healthy = results.filter((r) => r.ok && r.listed && r.kind === 'nostr').length
const spare = results.filter((r) => r.ok && r.listed && r.kind === 'torrent').length
console.log(`\nHealthy listed Nostr relays: ${healthy} of ${RELAYS.length} (minimum ${MIN_HEALTHY}).`)
console.log(`Healthy fallback trackers: ${spare} of ${TRACKERS.length}.`)
if (healthy < MIN_HEALTHY) {
  console.log('Below the minimum: the list needs renewing (npm run relays:check -- --all).')
  process.exit(1)
}
