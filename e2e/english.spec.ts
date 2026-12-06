import { test, expect, type Browser, type Page } from '@playwright/test'
import { generateCode } from '../src/house'
import { fill } from '../src/texts'
import { en } from '../src/texts/en'

// La aplicación en inglés: un navegador en en-US. Pocas pruebas: que cada pantalla sale en inglés y cabe.
// Las de comportamiento están en smoke.spec.ts, en español.
const LOCALE = 'en-US'
test.use({ locale: LOCALE })

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

// Como en smoke.spec.ts: nada más ancho que la pantalla, y ningún botón o píldora con el texto cortado.
const noSideScrollOf = (page: Page) =>
  page.evaluate(() => {
    const app = document.getElementById('app')!
    return document.documentElement.scrollWidth <= window.innerWidth && app.scrollWidth <= app.clientWidth && app.clientWidth <= window.innerWidth
  })
const clippedLabels = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('button, .pill')]
      .filter((b) => b.getClientRects().length > 0 && !b.closest('[hidden]'))
      .filter((b) => b.scrollWidth > b.clientWidth + 1)
      .map((b) => b.textContent),
  )
async function fits(page: Page) {
  expect(await noSideScrollOf(page)).toBe(true)
  expect(await clippedLabels(page)).toEqual([])
}

const narrow = (browser: Browser) => browser.newContext({ locale: LOCALE, viewport: { width: 320, height: 568 }, deviceScaleFactor: 2 })

test('en inglés: el inicio sin vincular y vinculado, con <html lang="en"> y el título traducido', async ({ page }) => {
  await page.goto('/app/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page).toHaveTitle(en['título'])
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(en['título'])
  await expect(button(page, en['botón ver'])).toHaveAccessibleDescription(en['ver descripción sin vincular'])
  await expect(button(page, en['botón cámara'])).toHaveAccessibleDescription(en['cámara descripción'])
  await expect(page.getByRole('list', { name: en['pasos nombre'] }).getByRole('listitem')).toContainText([en['paso 1'], en['paso 2'], en['paso 3']])
  await expect(page.locator('.setup-foot button')).toHaveText([en['ayuda enlace'], en['privacidad enlace']])
  await expect(page.locator('.screen').getByText(en['aviso apoyo'], { exact: true })).toBeVisible()

  await page.goto('about:blank')
  await page.goto(`/app/#casa=${generateCode()}`)
  await expect(button(page, en['botón ver'])).toHaveAccessibleDescription(en['ver descripción'])
  await expect(page.locator('.setup-foot button')).toHaveText([en['botón qr'], en['botón desvincular'], en['ayuda enlace'], en['privacidad enlace']])
  // Sin restos en español a la vista.
  await expect(page.locator('#app')).not.toContainText(/Cámara|Espectador|Privacidad|¿/)
})

test('en inglés, a 320×568: el inicio (los dos estados), las hojas de ayuda y de privacidad caben y "Close" se alcanza', async ({ browser }) => {
  const context = await narrow(browser)
  try {
    const page = await context.newPage()
    for (const hash of ['', `#casa=${generateCode()}`]) {
      await page.goto('about:blank')
      await page.goto(`/app/${hash}`)
      await expect(button(page, en['botón ver'])).toBeVisible()
      await fits(page)
      for (const [link, title, texts] of [
        [en['ayuda enlace'], en['ayuda título'], [en['ayuda cámara'], en['ayuda ver'], en['ayuda alarma'], en['ayuda red'], en['aviso apoyo']]],
        [en['privacidad enlace'], en['privacidad título'], [en['privacidad nada'], en['privacidad dispositivo'], en['privacidad red'], en['privacidad servidores']]],
      ] as const) {
        await button(page, link).scrollIntoViewIfNeeded()
        await button(page, link).click()
        const sheet = page.getByRole('dialog', { name: title })
        await expect(sheet).toBeVisible()
        for (const text of texts) await expect(sheet.getByText(text, { exact: true })).toBeAttached()
        await fits(page)
        const close = sheet.getByRole('button', { name: en['cerrar'], exact: true })
        await close.scrollIntoViewIfNeeded()
        await expect(close).toBeInViewport({ ratio: 1 })
        await close.click()
        await expect(sheet).toBeHidden()
      }
    }
    // Escape también cierra la de privacidad.
    await button(page, en['privacidad enlace']).click()
    await expect(page.getByRole('dialog', { name: en['privacidad título'] })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: en['privacidad título'] })).toBeHidden()
  } finally {
    await context.close()
  }
})

test('en inglés: el espectador antes del toque cabe a 320×568, y con una cámara emitiendo llega a "Live"; las píldoras de la cámara', async ({ browser }) => {
  const cameraContext = await narrow(browser)
  const viewerContext = await narrow(browser)
  try {
    const camera = await cameraContext.newPage()
    await camera.goto('/app/')
    await button(camera, en['botón cámara']).click()
    const qr = camera.getByRole('dialog', { name: en['qr título'] })
    await expect(qr).toBeVisible()
    await expect(qr.getByText(en['qr escanear'], { exact: true })).toBeVisible()
    await fits(camera)
    const link = (await qr.locator('canvas').getAttribute('data-url'))!
    await qr.getByRole('button', { name: en['cerrar'], exact: true }).click()
    await expect(qr).toBeHidden()
    await expect(camera.locator('.status')).toHaveText(en['cámara emitiendo'])
    await expect(camera.locator('.viewers')).toHaveText(fill(en['cámara viendo'], { n: 0 }))
    // La bandeja: rótulos cortos a la vista, nombres completos para el lector de pantalla.
    for (const [short, name] of [
      [en['acción girar'], en['botón cambiar cámara']],
      [en['acción noche'], en['botón noche']],
      [en['acción añadir'], en['botón qr']],
    ])
      await expect(button(camera, name)).toHaveText(short)
    await expect(camera.getByText(en['cámara atenuado'], { exact: true })).toBeVisible()
    await fits(camera)

    const viewer = await viewerContext.newPage()
    await viewer.goto(link)
    await expect(viewer.locator('html')).toHaveAttribute('lang', 'en')
    const tap = button(viewer, en['ver inicio'])
    await expect(tap).toBeVisible()
    await expect(viewer.getByText(en['ver inicio aviso'], { exact: true })).toBeVisible()
    await expect(viewer.getByText(en['aviso apoyo'], { exact: true })).toBeVisible()
    await expect(button(viewer, en['volver'])).toBeVisible()
    await fits(viewer)
    await tap.click()
    await expect(viewer.getByText(en['ver directo'], { exact: true })).toBeVisible({ timeout: 60_000 })
    await expect(viewer.getByText(en['aviso apoyo'], { exact: true })).toHaveCount(0)
    await expect(viewer.getByRole('meter', { name: en['nivel de ruido'] })).toBeVisible()
    await expect(viewer.getByLabel(en['brillo'])).toBeVisible()
    await expect(button(viewer, en['botón noche'])).toBeVisible()
    await fits(viewer)
    await expect(camera.locator('.viewers')).toHaveText(fill(en['cámara viendo'], { n: 1 }))
    await fits(camera)
  } finally {
    await cameraContext.close()
    await viewerContext.close()
  }
})
