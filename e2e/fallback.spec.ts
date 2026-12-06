import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { generateCode } from '../src/house'
import { RELAYS } from '../src/relays'
import { T, fill } from '../src/texts'

// The fallback route (WebTorrent trackers, src/link.ts): with the Nostr relays down for one of the two
// devices, or for both, the viewer still reaches "Live" ("En directo"). Uses public trackers.

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

// The listed Nostr relays, down for this device: the WebSocket closes without opening.
const isRelay = (url: URL) => RELAYS.some((r) => url.href.replace(/\/$/, '') === r.replace(/\/$/, ''))
const blockNostr = (context: BrowserContext) => context.routeWebSocket(isRelay, (ws) => ws.close())

async function pairWithBlocked(browser: Browser, blocked: { camera: boolean; viewer: boolean }) {
  const code = generateCode()
  const cameraContext = await browser.newContext()
  const viewerContext = await browser.newContext()
  if (blocked.camera) await blockNostr(cameraContext)
  if (blocked.viewer) await blockNostr(viewerContext)
  const camera = await cameraContext.newPage()
  const viewer = await viewerContext.newPage()
  const logs: string[] = []
  for (const [name, page] of [['A', camera], ['B', viewer]] as const) {
    page.on('console', (m) => logs.push(`${name} ${m.type()}: ${m.text()}`))
    page.on('pageerror', (e) => logs.push(`${name} pageerror: ${e.message}`))
  }
  try {
    await camera.goto(`/app/#house=${code}`)
    await button(camera, T['camera button']).click()
    await expect(camera.locator('.status')).toHaveText(T['camera streaming'])
    await viewer.goto(`/app/#house=${code}`)
    await button(viewer, T['viewer button']).click()
    const started = Date.now()
    await button(viewer, T['viewer start']).click()
    try {
      await expect(viewer.getByText(T['viewer live'])).toBeVisible({ timeout: 60_000 })
      await viewer.waitForFunction(() => (document.querySelector('video')?.videoWidth ?? 0) > 0, null, { timeout: 10_000 })
    } catch {
      const shown = await viewer.locator('#app').innerText().catch(() => '(no text)')
      throw new Error(`B doesn't reach "Live".\nB shows: ${JSON.stringify(shown)}\nConsole:\n${logs.slice(-30).join('\n')}`)
    }
    test.info().annotations.push({ type: 'seconds until "Live"', description: ((Date.now() - started) / 1000).toFixed(1) })
    // A single viewer for the camera (never two connections with the same one), and the route is still local.
    await expect(camera.locator('.viewers')).toHaveText(fill(T['camera viewers'], { n: 1 }))
    await expect(viewer.locator('.diag')).toContainText('solo red local', { timeout: 15_000 })
    // The fallback route worked: no warning that the pairing service is unreachable.
    await expect(viewer.getByText(T['relay-failed'])).toHaveCount(0)
    await expect(camera.getByText(T['relay-failed'])).toHaveCount(0)
    // And it holds: after 15 s, still one viewer and live.
    await viewer.waitForTimeout(15_000)
    await expect(camera.locator('.viewers')).toHaveText(fill(T['camera viewers'], { n: 1 }))
    await expect(viewer.getByText(T['viewer live'])).toBeVisible()
  } finally {
    await cameraContext.close()
    await viewerContext.close()
  }
}

test('with no Nostr relays on the viewer, it finds the camera over the fallback route and reaches "Live"', async ({ browser }) => {
  await pairWithBlocked(browser, { camera: false, viewer: true })
})

test('with no Nostr relays on the camera, the viewer finds it over the fallback route', async ({ browser }) => {
  await pairWithBlocked(browser, { camera: true, viewer: false })
})

test('with no Nostr relays on either, they find each other over the fallback route', async ({ browser }) => {
  await pairWithBlocked(browser, { camera: true, viewer: true })
})
