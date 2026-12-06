import { test, expect, type Page } from '@playwright/test'
import { LEGACY_STORAGE_KEY, STORAGE_KEY, generateCode } from '../src/house'
// As in smoke.spec.ts: the expected texts come from the Spanish dictionary (`T` in Node follows the machine's language).
import { es as T } from '../src/texts/es'

// What stays stored on each device after pairing and watching live (what the privacy sheet says):
// only the pairing code in localStorage; nothing in IndexedDB (Trystero runs without a persistent identity).

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

const stored = (page: Page) =>
  page.evaluate(async () => ({
    localStorage: Object.keys(localStorage).sort(),
    indexedDB: (await indexedDB.databases()).map((d) => d.name),
  }))

test('after pairing, only the code is left in localStorage and nothing in IndexedDB', async ({ browser }) => {
  const code = generateCode()
  const cameraContext = await browser.newContext()
  const viewerContext = await browser.newContext()
  try {
    const camera = await cameraContext.newPage()
    const viewer = await viewerContext.newPage()
    await camera.goto(`/app/#house=${code}`)
    await button(camera, T['camera button']).click()
    await viewer.goto(`/app/#house=${code}`)
    await button(viewer, T['viewer button']).click()
    await button(viewer, T['viewer start']).click()
    await expect(viewer.getByText(T['viewer live'])).toBeVisible({ timeout: 60_000 })
    // A few more seconds, in case something gets stored late.
    await viewer.waitForTimeout(3000)
    for (const page of [camera, viewer]) expect(await stored(page)).toEqual({ localStorage: [STORAGE_KEY], indexedDB: [] })
    expect(STORAGE_KEY).toBe('bm.house')
  } finally {
    await cameraContext.close()
    await viewerContext.close()
  }
})

test('a device paired by an earlier version (bm.casa, bm.brillo) stays paired, and its data moves to the new keys', async ({ page }) => {
  const code = generateCode()
  await page.goto('/app/')
  await page.evaluate(
    ([key, value]) => {
      localStorage.clear()
      localStorage.setItem(key, value)
      localStorage.setItem('bm.brillo', '250')
    },
    [LEGACY_STORAGE_KEY, code],
  )
  await page.reload()
  // Still paired: the viewer card is enabled and "Desvincular este dispositivo" is offered.
  await expect(button(page, T['unpair button'])).toBeVisible()
  await expect(button(page, T['viewer button'])).toBeEnabled()
  expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({ [STORAGE_KEY]: code, 'bm.brillo': '250' })
  // The viewer reads the brightness (and moves it) when it opens.
  await button(page, T['viewer button']).click()
  await expect(page.getByLabel(T['brightness'])).toHaveValue('250')
  expect(await page.evaluate(() => ({ ...localStorage }))).toEqual({ [STORAGE_KEY]: code, 'bm.brightness': '250' })
})

test('unpairing a device migrated from bm.casa leaves nothing behind', async ({ page }) => {
  await page.goto('/app/')
  await page.evaluate((key) => localStorage.setItem(key, 'abcdefghjkmnpqrstuvw'), LEGACY_STORAGE_KEY)
  await page.reload()
  await button(page, T['unpair button']).click()
  await page.getByRole('dialog', { name: T['unpair title'] }).getByRole('button', { name: T['unpair confirm button'], exact: true }).click()
  await expect(button(page, T['unpair button'])).toBeHidden()
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([])
  await page.reload()
  await expect(button(page, T['unpair button'])).toBeHidden()
})
