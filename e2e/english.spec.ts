import { test, expect, type Browser, type Page } from '@playwright/test'
import { generateCode } from '../src/house'
import { fill } from '../src/texts'
import { en } from '../src/texts/en'

// The app in English: a browser in en-US. Few tests: that each screen comes out in English and fits.
// The behaviour tests are in smoke.spec.ts, in Spanish.
const LOCALE = 'en-US'
test.use({ locale: LOCALE })

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

// As in smoke.spec.ts: nothing wider than the screen, and no button or pill with clipped text.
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

test('in English: home unpaired and paired, with <html lang="en"> and the translated title', async ({ page }) => {
  await page.goto('/app/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page).toHaveTitle(en['title'])
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(en['title'])
  await expect(button(page, en['viewer button'])).toHaveAccessibleDescription(en['viewer description unpaired'])
  await expect(button(page, en['camera button'])).toHaveAccessibleDescription(en['camera description'])
  await expect(page.getByRole('list', { name: en['steps name'] }).getByRole('listitem')).toContainText([en['step 1'], en['step 2'], en['step 3']])
  await expect(page.locator('.setup-foot button')).toHaveText([en['help link'], en['privacy link']])
  await expect(page.locator('.screen').getByText(en['aid notice'], { exact: true })).toBeVisible()

  await page.goto('about:blank')
  await page.goto(`/app/#house=${generateCode()}`)
  await expect(button(page, en['viewer button'])).toHaveAccessibleDescription(en['viewer description'])
  await expect(page.locator('.setup-foot button')).toHaveText([en['qr button'], en['unpair button'], en['help link'], en['privacy link']])
  // No Spanish leftovers in sight.
  await expect(page.locator('#app')).not.toContainText(/Cámara|Espectador|Privacidad|¿/)
})

test('in English, at 320×568: home (both states), the help and privacy sheets fit and "Close" is reachable', async ({ browser }) => {
  const context = await narrow(browser)
  try {
    const page = await context.newPage()
    for (const hash of ['', `#house=${generateCode()}`]) {
      await page.goto('about:blank')
      await page.goto(`/app/${hash}`)
      await expect(button(page, en['viewer button'])).toBeVisible()
      await fits(page)
      for (const [link, title, texts] of [
        [en['help link'], en['help title'], [en['help camera'], en['help viewer'], en['help alarm'], en['help network'], en['aid notice']]],
        [en['privacy link'], en['privacy title'], [en['privacy nothing'], en['privacy device'], en['privacy network'], en['privacy servers']]],
      ] as const) {
        await button(page, link).scrollIntoViewIfNeeded()
        await button(page, link).click()
        const sheet = page.getByRole('dialog', { name: title })
        await expect(sheet).toBeVisible()
        for (const text of texts) await expect(sheet.getByText(text, { exact: true })).toBeAttached()
        await fits(page)
        const close = sheet.getByRole('button', { name: en['close'], exact: true })
        await close.scrollIntoViewIfNeeded()
        await expect(close).toBeInViewport({ ratio: 1 })
        await close.click()
        await expect(sheet).toBeHidden()
      }
    }
    // Escape also closes the privacy one.
    await button(page, en['privacy link']).click()
    await expect(page.getByRole('dialog', { name: en['privacy title'] })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: en['privacy title'] })).toBeHidden()
  } finally {
    await context.close()
  }
})

test('in English: the viewer before the tap fits at 320×568, and with a camera streaming it reaches "Live"; the camera pills', async ({ browser }) => {
  const cameraContext = await narrow(browser)
  const viewerContext = await narrow(browser)
  try {
    const camera = await cameraContext.newPage()
    await camera.goto('/app/')
    await button(camera, en['camera button']).click()
    const qr = camera.getByRole('dialog', { name: en['qr title'] })
    await expect(qr).toBeVisible()
    await expect(qr.getByText(en['qr scan'], { exact: true })).toBeVisible()
    await fits(camera)
    const link = (await qr.locator('canvas').getAttribute('data-url'))!
    await qr.getByRole('button', { name: en['close'], exact: true }).click()
    await expect(qr).toBeHidden()
    await expect(camera.locator('.status')).toHaveText(en['camera streaming'])
    await expect(camera.locator('.viewers')).toHaveText(fill(en['camera viewers'], { n: 0 }))
    // The tray: short labels on screen, full names for the screen reader.
    for (const [short, name] of [
      [en['action flip'], en['switch camera button']],
      [en['action night'], en['night button']],
      [en['action add'], en['qr button']],
    ])
      await expect(button(camera, name)).toHaveText(short)
    await expect(camera.getByText(en['camera dimmed'], { exact: true })).toBeVisible()
    await fits(camera)

    const viewer = await viewerContext.newPage()
    await viewer.goto(link)
    await expect(viewer.locator('html')).toHaveAttribute('lang', 'en')
    const tap = button(viewer, en['viewer start'])
    await expect(tap).toBeVisible()
    await expect(viewer.getByText(en['viewer start notice'], { exact: true })).toBeVisible()
    await expect(viewer.getByText(en['aid notice'], { exact: true })).toBeVisible()
    await expect(button(viewer, en['back'])).toBeVisible()
    await fits(viewer)
    await tap.click()
    await expect(viewer.getByText(en['viewer live'], { exact: true })).toBeVisible({ timeout: 60_000 })
    await expect(viewer.getByText(en['aid notice'], { exact: true })).toHaveCount(0)
    await expect(viewer.getByRole('meter', { name: en['noise level'] })).toBeVisible()
    await expect(viewer.getByLabel(en['brightness'])).toBeVisible()
    await expect(button(viewer, en['night button'])).toBeVisible()
    await fits(viewer)
    await expect(camera.locator('.viewers')).toHaveText(fill(en['camera viewers'], { n: 1 }))
    await fits(camera)
  } finally {
    await cameraContext.close()
    await viewerContext.close()
  }
})
