import { test, expect, type Page } from '@playwright/test'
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

test('un espectador ve a la cámara', async ({ browser }) => {
  // Un código nuevo en cada ejecución, para no coincidir con otra sala en los relés públicos.
  const code = generateCode()
  const camera = await (await browser.newContext()).newPage()
  const viewer = await (await browser.newContext()).newPage()
  const logs: string[] = []
  for (const [name, page] of [['A', camera], ['B', viewer]] as const) {
    page.on('console', (m) => logs.push(`${name} ${m.type()}: ${m.text()}`))
    page.on('pageerror', (e) => logs.push(`${name} pageerror: ${e.message}`))
  }

  await camera.goto(`/#casa=${code}`)
  await button(camera, T['botón cámara']).click()
  await viewer.goto(`/#casa=${code}`)
  await button(viewer, T['botón ver']).click()
  await button(viewer, T['ver inicio']).click()

  const failure = async (what: string) => {
    const shown = await viewer.locator('#app').innerText().catch(() => '(sin texto)')
    const cameraShown = await camera.locator('#app').innerText().catch(() => '(sin texto)')
    return new Error(
      `${what}\nB muestra: ${JSON.stringify(shown)}\nA muestra: ${JSON.stringify(cameraShown)}\nConsola:\n${logs.slice(-30).join('\n')}`,
    )
  }

  try {
    try {
      await viewer.waitForFunction(() => (document.querySelector('video')?.videoWidth ?? 0) > 0, null, { timeout: 60_000 })
    } catch {
      throw await failure('B no recibe vídeo de A en 60 s.')
    }
    try {
      await expect(viewer.locator('.diag')).toContainText('solo red local', { timeout: 15_000 })
      await expect(viewer.locator('.diag')).not.toContainText('NO es solo red local')
    } catch {
      throw await failure('La línea de diagnóstico de B no dice "solo red local".')
    }
  } finally {
    await camera.context().close()
    await viewer.context().close()
  }
})
