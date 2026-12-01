import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { generateCode } from '../src/house'
import { T } from '../src/texts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

test('sin código muestra la ayuda de escanear', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText(T['inicio ayuda'])).toBeVisible()
  await expect(button(page, T['botón crear'])).toBeVisible()
  await expect(button(page, T['botón cámara'])).toHaveCount(0)
  await expect(button(page, T['botón ver'])).toHaveCount(0)
})

test('el fragmento se guarda y se borra de la barra', async ({ page }) => {
  await page.goto('/#casa=abcdefghjkmnpqrstuvw')
  await expect(button(page, T['botón cámara'])).toBeVisible()
  expect(page.url()).not.toContain('casa=')
  await page.reload()
  await expect(button(page, T['botón cámara'])).toBeVisible()
  await expect(button(page, T['botón ver'])).toBeVisible()
})

type Pages = { camera: Page; viewer: Page; failure(what: string): Promise<Error> }

// A pulsa "Cámara" y B pulsa "Ver" y "Toca para ver", con el mismo código de casa.
// `prepareViewer` corre antes de que B cargue la página.
async function withHouse(browser: Browser, body: (p: Pages) => Promise<void>, prepareViewer?: (b: BrowserContext) => Promise<unknown>) {
  // Un código nuevo en cada ejecución, para no coincidir con otra sala en los relés públicos.
  const code = generateCode()
  const cameraContext = await browser.newContext()
  const viewerContext = await browser.newContext()
  await prepareViewer?.(viewerContext)
  const camera = await cameraContext.newPage()
  const viewer = await viewerContext.newPage()
  const logs: string[] = []
  for (const [name, page] of [['A', camera], ['B', viewer]] as const) {
    page.on('console', (m) => logs.push(`${name} ${m.type()}: ${m.text()}`))
    page.on('pageerror', (e) => logs.push(`${name} pageerror: ${e.message}`))
  }
  const failure = async (what: string) => {
    const shown = await viewer.locator('#app').innerText().catch(() => '(sin texto)')
    const cameraShown = await camera.locator('#app').innerText().catch(() => '(sin texto)')
    return new Error(
      `${what}\nB muestra: ${JSON.stringify(shown)}\nA muestra: ${JSON.stringify(cameraShown)}\nConsola:\n${logs.slice(-30).join('\n')}`,
    )
  }

  try {
    await camera.goto(`/#casa=${code}`)
    await button(camera, T['botón cámara']).click()
    await viewer.goto(`/#casa=${code}`)
    await button(viewer, T['botón ver']).click()
    await button(viewer, T['ver inicio']).click()
    await body({ camera, viewer, failure })
  } finally {
    await cameraContext.close()
    await viewerContext.close()
  }
}

async function expectVideo({ viewer, failure }: Pages) {
  try {
    await viewer.waitForFunction(() => (document.querySelector('video')?.videoWidth ?? 0) > 0, null, { timeout: 60_000 })
  } catch {
    throw await failure('B no recibe vídeo de A en 60 s.')
  }
}

test('un espectador ve a la cámara', async ({ browser }) => {
  await withHouse(browser, async (p) => {
    await expectVideo(p)
    try {
      await expect(p.viewer.locator('.diag')).toContainText('solo red local', { timeout: 15_000 })
      await expect(p.viewer.locator('.diag')).not.toContainText('NO es solo red local')
    } catch {
      throw await p.failure('La línea de diagnóstico de B no dice "solo red local".')
    }
  })
})

test('desde "En directo", Volver lleva a la pantalla de inicio', async ({ browser }) => {
  await withHouse(browser, async (p) => {
    await expectVideo(p)
    await expect(p.viewer.getByText(T['ver directo'])).toBeVisible()
    await button(p.viewer, T['volver']).click()
    await expect(button(p.viewer, T['botón cámara'])).toBeVisible()
    await expect(button(p.viewer, T['botón ver'])).toBeVisible()
    await expect(p.viewer.locator('video')).toHaveCount(0)
  })
})

test('si play() falla, no dice "En directo" y otro toque lo reintenta', async ({ browser }) => {
  // B rechaza el primer play() con vídeo, como hace iOS cuando no hubo toque.
  const rejectFirstPlay = async (context: BrowserContext) =>
    context.addInitScript(() => {
      let rejections = 1
      const play = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        if (this.srcObject && rejections > 0) {
          rejections--
          return Promise.reject(new DOMException('bloqueado', 'NotAllowedError'))
        }
        return play.call(this)
      }
    })
  await withHouse(
    browser,
    async (p) => {
      try {
        await expect(button(p.viewer, T['ver inicio'])).toBeVisible({ timeout: 60_000 })
      } catch {
        throw await p.failure('B no vuelve a mostrar "Toca para ver" tras el play() rechazado.')
      }
      await expect(p.viewer.getByText(T['ver directo'])).toHaveCount(0)
      await button(p.viewer, T['ver inicio']).click()
      await expect(p.viewer.getByText(T['ver directo'])).toBeVisible()
      await expect(button(p.viewer, T['ver inicio'])).toBeHidden()
    },
    rejectFirstPlay,
  )
})
