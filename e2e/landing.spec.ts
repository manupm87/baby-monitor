import { test, expect, type Page } from '@playwright/test'
import { generateCode } from '../src/house'
import { LANDING_TEXTS } from '../src/landing/page'
import { en as appEn } from '../src/texts/en'
// Como en smoke.spec.ts: el navegador va en español (playwright.config.ts) y los textos esperados salen del
// diccionario español, no de `T` (que en Node sigue el idioma de la máquina).
import { es as T } from '../src/texts/es'

// La página de presentación (la raíz y /en/) y su relación con la versión web (/app/). Nada de esto
// necesita relés: no hay emparejamiento.

const L = LANDING_TEXTS.es
const E = LANDING_TEXTS.en
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true })
const path = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

test('la raíz es la página de presentación en español, y "Usar la versión web" abre la aplicación', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'es')
  await expect(page).toHaveTitle(L['meta título'])
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(L['portada título'])
  // El navegador de las pruebas prefiere español: no se ofrece el otro idioma arriba.
  await expect(page.getByText(L['otro idioma aviso'])).toBeHidden()
  // La aplicación para iPhone aún no está publicada: lo dice, y no ofrece descarga.
  await expect(page.getByRole('article', { name: L['aplicación nombre'] })).toContainText(L['aplicación etiqueta'])
  await expect(link(page, L['aplicación descargar'])).toHaveCount(0)
  // No guarda nada.
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([])

  await link(page, L['portada usar']).first().click()
  await expect(button(page, T['botón cámara'])).toBeVisible()
  expect(path(page)).toBe('/app/')
  expect(errors).toEqual([])
})

test('las anclas de la cabecera llevan a su sección', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('navigation', { name: L['nav nombre'] }).getByRole('link', { name: L['nav versiones'], exact: true }).click()
  await expect(page.getByRole('heading', { name: L['versiones título'], exact: true })).toBeInViewport()
  await page.getByRole('navigation', { name: L['nav nombre'] }).getByRole('link', { name: L['nav privacidad'], exact: true }).click()
  await expect(page.getByRole('heading', { name: L['privacidad título'], exact: true })).toBeInViewport()
})

test('un enlace de emparejamiento antiguo, en la raíz, abre el espectador de la versión web', async ({ page }) => {
  await page.goto(`/#casa=${generateCode()}&modo=ver`)
  await expect(button(page, T['ver inicio'])).toBeVisible()
  // En la versión web, y sin el código a la vista.
  expect(path(page)).toBe('/app/')
  expect(page.url()).not.toContain('casa=')
})

test('un dispositivo vinculado que abre la raíz va a la versión web; "Acerca de" lo devuelve a la página de presentación', async ({ page }) => {
  await page.goto(`/app/#casa=${generateCode()}`)
  await expect(button(page, T['botón desvincular'])).toBeVisible()
  await page.goto('about:blank')
  await page.goto('/')
  await expect(button(page, T['botón desvincular'])).toBeVisible()
  expect(path(page)).toBe('/app/')

  await link(page, T['acerca enlace']).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(L['portada título'])
  expect(path(page)).toBe('/?info')
  // Y de vuelta a la versión web, sigue vinculado.
  await page.getByRole('banner').getByRole('link', { name: L['nav abrir'], exact: true }).click()
  await expect(button(page, T['botón desvincular'])).toBeVisible()
})

test('sin vincular, "Acerca de" también está, en la misma fila que "Privacidad"', async ({ page }) => {
  await page.goto('/app/')
  await expect(link(page, T['acerca enlace'])).toBeVisible()
  await expect(page.locator('.foot-row').last().locator('button, a')).toHaveText([T['ayuda enlace'], T['privacidad enlace'], T['acerca enlace']])
  await link(page, T['acerca enlace']).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(L['portada título'])
})

test('con el navegador en inglés: la raíz ofrece la página inglesa, y la versión web enlaza a ella', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-US' })
  try {
    const page = await context.newPage()
    await page.goto('/')
    // Sigue en español (no redirige por idioma), con el aviso arriba.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(L['portada título'])
    await expect(page.getByText(L['otro idioma aviso'])).toBeVisible()
    await link(page, L['otro idioma ir']).click()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page).toHaveTitle(E['meta título'])
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(E['portada título'])
    await expect(page.getByText(E['otro idioma aviso'])).toBeHidden()
    expect(path(page)).toBe('/en/')

    await link(page, E['portada usar']).first().click()
    await expect(button(page, appEn['botón cámara'])).toBeVisible()
    expect(path(page)).toBe('/app/')
    await link(page, appEn['acerca enlace']).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(E['portada título'])
    expect(path(page)).toBe('/en/')

    // "Español" lleva a la raíz y se queda en ella.
    await page.getByRole('navigation').getByRole('link', { name: E['otro idioma'], exact: true }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(L['portada título'])
    expect(path(page)).toBe('/?info')
  } finally {
    await context.close()
  }
})

test('en un móvil estrecho (320×568) la página de presentación no se desplaza de lado, en ningún idioma', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 2 })
  try {
    const page = await context.newPage()
    for (const [url, texts] of [['/', L], ['/en/', E]] as const) {
      await page.goto(url)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts['portada título'])
      expect(await noSideScroll(page)).toBe(true)
      // La cabecera, en una línea: la marca y el botón de abrir la versión web, los dos a la vista.
      await expect(page.getByRole('banner').getByRole('link', { name: texts['nav abrir'], exact: true })).toBeInViewport({ ratio: 1 })
      // Una pregunta se abre y enseña su respuesta.
      await page.getByText(texts['pregunta fuera'], { exact: true }).click()
      await expect(page.getByText(texts['respuesta fuera'], { exact: true })).toBeVisible()
      expect(await noSideScroll(page)).toBe(true)
    }
  } finally {
    await context.close()
  }
})
