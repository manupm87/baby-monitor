import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { generateCode } from '../src/house'
import { RELAYS } from '../src/relays'
import { T, fill } from '../src/texts'

// La vía de reserva (rastreadores de WebTorrent, src/link.ts): con los relés Nostr caídos para uno de los
// dos dispositivos, o para los dos, el espectador llega igual a "En directo". Usa rastreadores públicos.

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

// Los relés Nostr de la lista, caídos para este dispositivo: el WebSocket se cierra sin abrirse.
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
    await camera.goto(`/app/#casa=${code}`)
    await button(camera, T['botón cámara']).click()
    await expect(camera.locator('.status')).toHaveText(T['cámara emitiendo'])
    await viewer.goto(`/app/#casa=${code}`)
    await button(viewer, T['botón ver']).click()
    const started = Date.now()
    await button(viewer, T['ver inicio']).click()
    try {
      await expect(viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 60_000 })
      await viewer.waitForFunction(() => (document.querySelector('video')?.videoWidth ?? 0) > 0, null, { timeout: 10_000 })
    } catch {
      const shown = await viewer.locator('#app').innerText().catch(() => '(sin texto)')
      throw new Error(`B no llega a "En directo".\nB muestra: ${JSON.stringify(shown)}\nConsola:\n${logs.slice(-30).join('\n')}`)
    }
    test.info().annotations.push({ type: 'segundos hasta "En directo"', description: ((Date.now() - started) / 1000).toFixed(1) })
    // Un solo espectador para la cámara (nunca dos conexiones con el mismo), y la ruta sigue siendo local.
    await expect(camera.locator('.viewers')).toHaveText(fill(T['cámara viendo'], { n: 1 }))
    await expect(viewer.locator('.diag')).toContainText('solo red local', { timeout: 15_000 })
    // La vía de reserva ha funcionado: no se avisa de que no hay servicio de emparejamiento.
    await expect(viewer.getByText(T['relay-failed'])).toHaveCount(0)
    await expect(camera.getByText(T['relay-failed'])).toHaveCount(0)
    // Y sigue: a los 15 s, todavía un espectador y en directo.
    await viewer.waitForTimeout(15_000)
    await expect(camera.locator('.viewers')).toHaveText(fill(T['cámara viendo'], { n: 1 }))
    await expect(viewer.getByText(T['ver directo'])).toBeVisible()
  } finally {
    await cameraContext.close()
    await viewerContext.close()
  }
}

test('sin relés Nostr en el espectador, encuentra la cámara por la vía de reserva y llega a "En directo"', async ({ browser }) => {
  await pairWithBlocked(browser, { camera: false, viewer: true })
})

test('sin relés Nostr en la cámara, el espectador la encuentra por la vía de reserva', async ({ browser }) => {
  await pairWithBlocked(browser, { camera: true, viewer: false })
})

test('sin relés Nostr en ninguno de los dos, se encuentran por la vía de reserva', async ({ browser }) => {
  await pairWithBlocked(browser, { camera: true, viewer: true })
})
