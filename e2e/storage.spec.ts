import { test, expect, type Page } from '@playwright/test'
import { generateCode } from '../src/house'
// Como en smoke.spec.ts: los textos esperados, del diccionario español (`T` en Node sigue el idioma de la máquina).
import { es as T } from '../src/texts/es'

// Qué queda guardado en cada dispositivo tras emparejar y ver en directo (lo que cuenta la hoja de privacidad):
// solo el código de emparejamiento en localStorage; nada en IndexedDB (Trystero va sin identidad persistente).

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

const stored = (page: Page) =>
  page.evaluate(async () => ({
    localStorage: Object.keys(localStorage).sort(),
    indexedDB: (await indexedDB.databases()).map((d) => d.name),
  }))

test('tras emparejar, solo queda el código en localStorage y nada en IndexedDB', async ({ browser }) => {
  const code = generateCode()
  const cameraContext = await browser.newContext()
  const viewerContext = await browser.newContext()
  try {
    const camera = await cameraContext.newPage()
    const viewer = await viewerContext.newPage()
    await camera.goto(`/app/#casa=${code}`)
    await button(camera, T['botón cámara']).click()
    await viewer.goto(`/app/#casa=${code}`)
    await button(viewer, T['botón ver']).click()
    await button(viewer, T['ver inicio']).click()
    await expect(viewer.getByText(T['ver directo'])).toBeVisible({ timeout: 60_000 })
    // Unos segundos más, por si algo se guarda tarde.
    await viewer.waitForTimeout(3000)
    for (const page of [camera, viewer]) expect(await stored(page)).toEqual({ localStorage: ['bm.casa'], indexedDB: [] })
  } finally {
    await cameraContext.close()
    await viewerContext.close()
  }
})
