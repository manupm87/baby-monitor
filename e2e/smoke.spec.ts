import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { generateCode } from '../src/house'
import { T, fill } from '../src/texts'

// = DIM_AFTER_MS de src/camera/screen.ts (ese módulo carga Trystero y el DOM; aquí no se importa).
const DIM_AFTER_MS = 10_000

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

type Pages = { code: string; camera: Page; viewer: Page; failure(what: string): Promise<Error> }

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
    await body({ code, camera, viewer, failure })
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

test('si el sistema pausa el vídeo, deja de decir "En directo" y un toque lo reanuda', async ({ browser }) => {
  await withHouse(browser, async (p) => {
    await expectVideo(p)
    await expect(p.viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 15_000 })
    await p.viewer.evaluate(() => document.querySelector('video')!.pause())
    await expect(p.viewer.getByText(T['ver directo'])).toHaveCount(0)
    await expect(button(p.viewer, T['ver inicio'])).toBeVisible()
    await button(p.viewer, T['ver inicio']).click()
    await expect(p.viewer.getByText(T['ver directo'])).toBeVisible()
    await expect(button(p.viewer, T['ver inicio'])).toBeHidden()
  })
})

test('cerrar la cámara dispara el aviso', async ({ browser }) => {
  // En B se cuentan los osciladores que suenan (arrancados y no parados).
  const countOscillators = async (context: BrowserContext) =>
    context.addInitScript(() => {
      const w = window as unknown as { oscillators: number }
      w.oscillators = 0
      const { start, stop } = OscillatorNode.prototype
      OscillatorNode.prototype.start = function (this: OscillatorNode, ...args: [number?]) {
        w.oscillators++
        return start.apply(this, args)
      }
      OscillatorNode.prototype.stop = function (this: OscillatorNode, ...args: [number?]) {
        w.oscillators--
        return stop.apply(this, args)
      }
    })
  const oscillators = (page: Page) => page.evaluate(() => (window as unknown as { oscillators: number }).oscillators)
  await withHouse(
    browser,
    async (p) => {
      await expectVideo(p)
      await expect(p.viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 15_000 })
      expect(await oscillators(p.viewer)).toBe(0)
      await p.camera.close()
      try {
        await expect(p.viewer.getByText(T['ver sin señal'], { exact: true })).toBeVisible({ timeout: 15_000 })
      } catch {
        throw await p.failure('B no muestra "SIN SEÑAL" en 15 s tras cerrar la cámara.')
      }
      await expect(button(p.viewer, T['botón alarma'])).toBeVisible()
      await expect(p.viewer.getByText(T['ver directo'])).toHaveCount(0)
      expect(await oscillators(p.viewer)).toBe(1)
      // Silenciar para el sonido pero mantiene el aviso.
      await button(p.viewer, T['botón alarma']).click()
      await expect(button(p.viewer, T['botón alarma'])).toBeHidden()
      await expect(p.viewer.getByText(T['ver sin señal'], { exact: true })).toBeVisible()
      expect(await oscillators(p.viewer)).toBe(0)
    },
    countOscillators,
  )
})

const previewStreamId = (page: Page) =>
  page.evaluate(() => (document.querySelector('video')?.srcObject as MediaStream | null)?.id ?? null)

// Cuenta fotogramas nuevos en el <video> de la página; false si no llegan 5 en 10 s.
const framesArrive = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        const video = document.querySelector('video')!
        let n = 0
        const step = () => (++n >= 5 ? resolve(true) : video.requestVideoFrameCallback(step))
        video.requestVideoFrameCallback(step)
        setTimeout(() => resolve(false), 10_000)
      }),
  )

test('la cámara enseña el QR sin dejar de grabar, cambia de cámara y se atenúa', async ({ page }) => {
  await page.goto(`/#casa=${generateCode()}`)
  await button(page, T['botón cámara']).click()
  const recording = fill(T['cámara estado'], { n: 0 })
  await expect(page.locator('.status')).toHaveText(recording)

  // Con el QR abierto no se atenúa, y la grabación sigue.
  await button(page, T['botón qr']).click()
  await expect(page.locator('.qr-overlay canvas')).toBeVisible()
  await page.waitForTimeout(DIM_AFTER_MS + 1000)
  await expect(page.locator('.dim')).toBeHidden()
  await expect(page.locator('.status')).toHaveText(recording)
  expect(await framesArrive(page)).toBe(true)
  await page.locator('.qr-overlay').click()
  await expect(page.locator('.qr-overlay')).toBeHidden()

  const before = await previewStreamId(page)
  await button(page, T['botón cambiar cámara']).click()
  await expect.poll(() => previewStreamId(page)).not.toBe(before)
  await expect(page.locator('.status')).toHaveText(recording)

  // Sin tocar, la capa negra aparece; un toque la quita.
  await expect(page.locator('.dim')).toBeVisible({ timeout: DIM_AFTER_MS + 5000 })
  await expect(page.locator('.dim-text')).toHaveText(recording)
  await page.locator('.dim').click()
  await expect(page.locator('.dim')).toBeHidden()
})

test('si la pista de la cámara termina, se reinicia la captura y los espectadores siguen viendo', async ({ browser }) => {
  await withHouse(browser, async (p) => {
    await expectVideo(p)
    const before = await previewStreamId(p.camera)
    await p.camera.evaluate(() => {
      const track = (document.querySelector('video')!.srcObject as MediaStream).getVideoTracks()[0]
      track.stop()
      track.dispatchEvent(new Event('ended'))
    })
    await expect.poll(() => previewStreamId(p.camera), { timeout: 15_000 }).not.toBe(before)
    await expect(p.camera.locator('.status')).toHaveText(fill(T['cámara estado'], { n: 1 }))
    await p.viewer.waitForTimeout(1000)
    if (!(await framesArrive(p.viewer))) throw await p.failure('B no recibe fotogramas nuevos tras reiniciar la captura.')

    // Un espectador que llega después recibe el stream nuevo.
    const lateContext = await browser.newContext()
    try {
      const late = await lateContext.newPage()
      await late.goto(`/#casa=${p.code}`)
      await button(late, T['botón ver']).click()
      await button(late, T['ver inicio']).click()
      if (!(await late.waitForFunction(() => (document.querySelector('video')?.videoWidth ?? 0) > 0, null, { timeout: 60_000 }).catch(() => null)))
        throw await p.failure('El espectador que llega tarde no recibe vídeo.')
      if (!(await framesArrive(late))) throw await p.failure('El espectador que llega tarde no recibe fotogramas.')
      await expect(p.camera.locator('.status')).toHaveText(fill(T['cámara estado'], { n: 2 }))
    } finally {
      await lateContext.close()
    }
  })
})

test('un toque sobre la pantalla atenuada no pulsa el botón de debajo', async ({ browser }) => {
  // Con pantalla táctil, como en el iPhone: el click llega donde acaba el toque.
  const context = await browser.newContext({ hasTouch: true })
  try {
    const page = await context.newPage()
    await page.goto(`/#casa=${generateCode()}`)
    await button(page, T['botón cámara']).click()
    const recording = fill(T['cámara estado'], { n: 0 })
    await expect(page.locator('.status')).toHaveText(recording)
    await expect(page.locator('.dim')).toBeVisible({ timeout: DIM_AFTER_MS + 5000 })

    const back = (await button(page, T['volver']).boundingBox())!
    await page.touchscreen.tap(back.x + back.width / 2, back.y + back.height / 2)
    await expect(page.locator('.dim')).toBeHidden()
    await page.waitForTimeout(500)
    await expect(page.locator('.status')).toHaveText(recording)
    await expect(button(page, T['volver'])).toBeVisible()
  } finally {
    await context.close()
  }
})
