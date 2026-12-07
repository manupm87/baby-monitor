import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { STALL_MS } from '../src/camera/watchdog'
import { routeBadge } from '../src/diag'
import { STORAGE_KEY, generateCode, isValidCode, shareUrl } from '../src/house'
import { isLanCandidate } from '../src/lan'
import { fill } from '../src/texts'
// These tests run in Spanish: the browser with `locale: 'es-ES'` (playwright.config.ts); the expected
// texts from the Spanish dictionary (not from `T`, which in Node follows the machine's language).
import { es as T } from '../src/texts/es'

// = DIM_AFTER_MS and QR_CLOSE_MS from src/camera/screen.ts (that module loads Trystero and the DOM; not imported here).
const DIM_AFTER_MS = 10_000
const QR_CLOSE_MS = 60_000

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

const storedCode = (page: Page) => page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)

// The camera streams: the "Emitiendo" pill and the viewers one (formerly a single line "Emitiendo · Espectadores: n").
async function expectStreaming(page: Page, n: number) {
  await expect(page.locator('.status')).toHaveText(T['camera streaming'])
  await expect(page.locator('.viewers')).toHaveText(fill(T['camera viewers'], { n }))
}

// The camera's QR sheet (the same as the home one).
const qrSheet = (page: Page) => page.getByRole('dialog', { name: T['qr title'] })
// The "Espectador" sheet on an unpaired device.
const linkSheet = (page: Page) => page.getByRole('dialog', { name: T['pair title'] })

// Opens "Detalles técnicos" on the camera. A tap first: if the screen has already dimmed, it only wakes it
// (and presses nothing); otherwise, it restarts the DIM_AFTER_MS count. `force`: the tap lands wherever.
async function openTech(page: Page) {
  await page.locator('.camera-hint').click({ force: true })
  await expect(page.locator('.dim')).toBeHidden()
  const tech = page.locator('details.tech')
  if (!(await tech.evaluate((d) => (d as HTMLDetailsElement).open))) await tech.locator('summary').click()
  await expect(tech).toHaveAttribute('open', '')
}

// Neither the document nor #app (what scrolls) has anything wider than the screen.
const noSideScrollOf = (page: Page) =>
  page.evaluate(() => {
    const app = document.getElementById('app')!
    return document.documentElement.scrollWidth <= window.innerWidth && app.scrollWidth <= app.clientWidth && app.clientWidth <= window.innerWidth
  })
// Visible buttons and pills whose text doesn't fit (clipped or overflowing).
const clippedLabels = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('button, .pill')]
      .filter((b) => b.getClientRects().length > 0 && !b.closest('[hidden]'))
      .filter((b) => b.scrollWidth > b.clientWidth + 1)
      .map((b) => b.textContent),
  )

test('a new device shows "Cámara" and "Espectador" and doesn\'t talk about "casa"', async ({ page }) => {
  await page.goto('/app/')
  await expect(button(page, T['camera button'])).toBeVisible()
  await expect(button(page, T['viewer button'])).toBeVisible()
  await expect(page.locator('#app')).not.toContainText(/casa/i)
  // "Espectador" comes first: it is what gets opened every night.
  const top = async (name: string) => (await button(page, name).boundingBox())!.y
  expect(await top(T['viewer button'])).toBeLessThan(await top(T['camera button']))
  // Without a code, nothing to share or unpair.
  await expect(button(page, T['qr button'])).toHaveCount(0)
  await expect(button(page, T['unpair button'])).toHaveCount(0)
})

test('a new device that taps "Espectador" doesn\'t open the viewer: a sheet explains how to pair it', async ({ page }) => {
  await page.goto('/app/')
  await button(page, T['viewer button']).click()
  const sheet = linkSheet(page)
  await expect(sheet).toBeVisible()
  await expect(sheet).toContainText(T['home unpaired'])
  // The field to paste the link: no page zoom when focused on iOS, no corrections.
  const field = sheet.getByRole('textbox', { name: T['pair paste'] })
  await expect(field).toBeVisible()
  await expect(field).toHaveAttribute('inputmode', 'url')
  await expect(field).toHaveAttribute('autocapitalize', 'off')
  await expect(field).toHaveAttribute('autocorrect', 'off')
  await expect(field).toHaveAttribute('spellcheck', 'false')
  expect(await field.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16)
  await expect(sheet.getByRole('button', { name: T['pair button'], exact: true })).toBeVisible()
  await expect(page.locator('video')).toHaveCount(0)
  await expect(button(page, T['viewer start'])).toHaveCount(0)
  // "Cerrar" closes it and leaves home as it was.
  await sheet.getByRole('button', { name: T['close'], exact: true }).click()
  await expect(sheet).toBeHidden()
  await expect(button(page, T['camera button'])).toBeVisible()
  expect(await storedCode(page)).toBeNull()
})

test('"Espectador" says what is needed only while the device is unpaired', async ({ page }) => {
  await page.goto('/app/')
  await expect(button(page, T['viewer button'])).toHaveAccessibleDescription(T['viewer description unpaired'])
  await expect(page.getByText(T['viewer description unpaired'])).toBeVisible()
  await page.goto('about:blank')
  await page.goto(`/app/#house=${generateCode()}`)
  await expect(button(page, T['viewer button'])).toHaveAccessibleDescription(T['viewer description'])
  await expect(page.getByText(T['viewer description unpaired'])).toHaveCount(0)
})

// The three getting-started steps, only when unpaired; "¿Cómo funciona?" always, in the footer.
const steps = (page: Page) => page.getByRole('list', { name: T['steps name'] })
const helpSheet = (page: Page) => page.getByRole('dialog', { name: T['help title'] })

test('unpaired, home shows the three steps and "¿Cómo funciona?", without "Añadir espectador" or "Desvincular"', async ({ page }) => {
  await page.goto('/app/')
  await expect(steps(page)).toBeVisible()
  await expect(steps(page).getByRole('listitem')).toContainText([T['step 1'], T['step 2'], T['step 3']])
  await expect(steps(page).getByRole('listitem')).toHaveCount(3)
  await expect(button(page, T['help link'])).toBeVisible()
  await expect(button(page, T['qr button'])).toHaveCount(0)
  await expect(button(page, T['unpair button'])).toHaveCount(0)
  // The steps sit between the brand and the cards.
  const top = async (l: ReturnType<typeof button>) => (await l.boundingBox())!.y
  expect(await top(steps(page))).toBeLessThan(await top(button(page, T['viewer button'])))
})

test('paired, home doesn\'t show the steps; the footer has "Añadir espectador" and "Desvincular", and below, "¿Cómo funciona?" and "Privacidad"', async ({ page }) => {
  await page.goto(`/app/#house=${generateCode()}`)
  await expect(button(page, T['viewer button'])).toBeVisible()
  await expect(steps(page)).toHaveCount(0)
  const foot = [T['qr button'], T['unpair button'], T['help link'], T['privacy link']]
  for (const name of foot) await expect(button(page, name)).toBeVisible()
  await expect(page.locator('.setup-foot button')).toHaveText(foot)
  // This device's actions on one row; the information ones on another below. Measured once the staggered
  // entrance has finished (while it rises, each piece is somewhere else).
  await expect(page.locator('.foot-row').nth(0).getByRole('button')).toHaveText([T['qr button'], T['unpair button']])
  await expect(page.locator('.foot-row').nth(1).getByRole('button')).toHaveText([T['help link'], T['privacy link']])
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.finished)))
  const top = async (name: string) => (await button(page, name).boundingBox())!.y
  expect(await top(T['help link'])).toBeGreaterThan(await top(T['unpair button']))
  expect(await top(T['help link'])).toBe(await top(T['privacy link']))
})

// The notice that it is an aid, before using the app: the last line of home, or in the viewer's tap box.
// On the screen, not in the help sheet (which carries it too).
const aidNotice = (page: Page) => page.locator('.screen').getByText(T['aid notice'], { exact: true })

test('the aid notice is the last line of home, unpaired and paired', async ({ page }) => {
  for (const hash of ['', `#house=${generateCode()}`]) {
    await page.goto('about:blank')
    await page.goto(`/app/${hash}`)
    await expect(button(page, T['viewer button'])).toBeVisible()
    await aidNotice(page).scrollIntoViewIfNeeded()
    await expect(aidNotice(page)).toBeVisible()
    const last = await page.locator('.screen.setup > :last-child').textContent()
    expect(last).toBe(T['aid notice'])
  }
})

const privacySheet = (page: Page) => page.getByRole('dialog', { name: T['privacy title'] })
const PRIVACY_ROWS = ['privacy nothing', 'privacy device', 'privacy network', 'privacy servers'] as const

test('"Privacidad" opens a sheet with four rows; "Cerrar" and Escape close it (unpaired and paired)', async ({ page }) => {
  for (const hash of ['', `#house=${generateCode()}`]) {
    await page.goto('about:blank')
    await page.goto(`/app/${hash}`)
    const sheet = privacySheet(page)
    await expect(sheet).toHaveCount(0)
    await button(page, T['privacy link']).click()
    await expect(sheet).toBeVisible()
    await expect(sheet.getByRole('listitem')).toHaveCount(4)
    for (const key of PRIVACY_ROWS) await expect(sheet.getByText(T[key], { exact: true })).toBeVisible()
    await sheet.getByRole('button', { name: T['close'], exact: true }).click()
    await expect(sheet).toBeHidden()
    await button(page, T['privacy link']).click()
    await expect(sheet).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    await expect(button(page, T['camera button'])).toBeVisible()
  }
})

test('on a narrow phone (320×568), the footer, the notice and the "Privacidad" sheet fit and "Cerrar" is reachable', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 2 })
  try {
    const page = await context.newPage()
    for (const hash of ['', `#house=${generateCode()}`]) {
      await page.goto('about:blank')
      await page.goto(`/app/${hash}`)
      await expect(button(page, T['viewer button'])).toBeVisible()
      expect(await noSideScrollOf(page)).toBe(true)
      expect(await clippedLabels(page)).toEqual([])
      const links = hash ? [T['qr button'], T['unpair button'], T['help link'], T['privacy link']] : [T['help link'], T['privacy link']]
      for (const target of [...links.map((name) => button(page, name)), aidNotice(page)]) {
        await target.scrollIntoViewIfNeeded()
        await expect(target).toBeInViewport({ ratio: 1 })
      }
      await button(page, T['privacy link']).click()
      const sheet = privacySheet(page)
      await expect(sheet).toBeVisible()
      expect(await noSideScrollOf(page)).toBe(true)
      expect(await clippedLabels(page)).toEqual([])
      const close = sheet.getByRole('button', { name: T['close'], exact: true })
      await close.scrollIntoViewIfNeeded()
      await expect(close).toBeInViewport({ ratio: 1 })
      await close.click()
      await expect(sheet).toBeHidden()
    }
  } finally {
    await context.close()
  }
})

test('"¿Cómo funciona?" opens a sheet that explains it; "Cerrar" and Escape close it', async ({ page }) => {
  await page.goto('/app/')
  const sheet = helpSheet(page)
  await expect(sheet).toHaveCount(0)
  await button(page, T['help link']).click()
  await expect(sheet).toBeVisible()
  for (const key of ['help camera', 'help viewer', 'help alarm', 'help network', 'aid notice'] as const)
    await expect(sheet.getByText(T[key], { exact: true })).toBeVisible()
  await expect(sheet.getByRole('listitem')).toHaveCount(4)
  // "Cerrar" closes it and, without waiting for the exit to finish, the cards behind work.
  await sheet.getByRole('button', { name: T['close'], exact: true }).click()
  await button(page, T['viewer button']).click({ timeout: 150 })
  await expect(linkSheet(page)).toBeVisible()
  await expect(sheet).toBeHidden()
  await linkSheet(page).getByRole('button', { name: T['close'], exact: true }).click()
  await expect(linkSheet(page)).toBeHidden()
  // Escape too.
  await button(page, T['help link']).click()
  await expect(sheet).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(button(page, T['camera button'])).toBeVisible()
  expect(await storedCode(page)).toBeNull()
})

test('on a narrow phone (320×568), the "¿Cómo funciona?" sheet scrolls and "Cerrar" is reachable', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 2 })
  try {
    const page = await context.newPage()
    await page.goto(`/app/#house=${generateCode()}`)
    const help = button(page, T['help link'])
    await help.scrollIntoViewIfNeeded()
    await help.click()
    const sheet = helpSheet(page)
    await expect(sheet).toBeVisible()
    expect(await noSideScrollOf(page)).toBe(true)
    expect(await clippedLabels(page)).toEqual([])
    const close = sheet.getByRole('button', { name: T['close'], exact: true })
    await close.scrollIntoViewIfNeeded()
    await expect(close).toBeInViewport({ ratio: 1 })
    await close.click()
    await expect(sheet).toBeHidden()
  } finally {
    await context.close()
  }
})

test('pasting the link of a streaming camera into "Espectador" pairs the device and reaches "En directo"', async ({ browser }) => {
  const cameraContext = await browser.newContext()
  const viewerContext = await browser.newContext()
  try {
    const camera = await cameraContext.newPage()
    await camera.goto('/app/')
    await button(camera, T['camera button']).click()
    await expect(qrSheet(camera)).toBeVisible()
    const link = (await qrSheet(camera).locator('canvas').getAttribute('data-url'))!
    const code = link.match(/#house=([a-z2-9]{20})/)![1]

    const viewer = await viewerContext.newPage()
    await viewer.goto('/app/')
    await button(viewer, T['viewer button']).click()
    const sheet = linkSheet(viewer)
    // With surrounding spaces, as it may arrive when pasted from a message.
    await sheet.getByRole('textbox', { name: T['pair paste'] }).fill(`  ${link} `)
    await sheet.getByRole('button', { name: T['pair button'], exact: true }).click()
    await expect(sheet).toHaveCount(0)
    expect(await storedCode(viewer)).toBe(code)
    await button(viewer, T['viewer start']).click()
    await expect(viewer.getByText(T['viewer live'])).toBeVisible({ timeout: 60_000 })
    await expectStreaming(camera, 1)
    // Now paired: going back, home has "Desvincular".
    await button(viewer, T['back']).click()
    await expect(button(viewer, T['unpair button'])).toBeVisible()
  } finally {
    await cameraContext.close()
    await viewerContext.close()
  }
})

test('pasting something that isn\'t a QR link warns, stores nothing and the sheet stays', async ({ page }) => {
  await page.goto('/app/')
  await button(page, T['viewer button']).click()
  const sheet = linkSheet(page)
  const field = sheet.getByRole('textbox', { name: T['pair paste'] })
  const link = sheet.getByRole('button', { name: T['pair button'], exact: true })
  const error = sheet.getByRole('alert')
  await expect(error).toBeHidden()
  for (const text of ['', 'hello', 'https://example.com/#house=nope&mode=view', 'https://example.com/#casa=nope&modo=ver']) {
    await field.fill(text)
    await link.click()
    await expect(error).toBeVisible()
    await expect(error).toHaveText(T['pair invalid'])
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(sheet).toBeVisible()
    // Changing the field clears the warning.
    await field.pressSequentially('x')
    await expect(error).toBeHidden()
  }
  expect(await storedCode(page)).toBeNull()
  await expect(page.locator('video')).toHaveCount(0)
  await expect(button(page, T['viewer start'])).toHaveCount(0)
  // Closing and reopening, the sheet starts clean.
  await sheet.getByRole('button', { name: T['close'], exact: true }).click()
  await expect(sheet).toBeHidden()
  await button(page, T['viewer button']).click()
  await expect(field).toHaveValue('')
  await expect(error).toBeHidden()
})

test('without localStorage, pasting the link into "Espectador" works with the code in memory', async ({ browser }) => {
  const context = await browser.newContext()
  try {
    await context.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('blocked', 'SecurityError')
        },
      })
    })
    const page = await context.newPage()
    await page.goto('/app/')
    await button(page, T['viewer button']).click()
    await linkSheet(page).getByRole('textbox', { name: T['pair paste'] }).fill(shareUrl(page.url(), generateCode()))
    await linkSheet(page).getByRole('button', { name: T['pair button'], exact: true }).click()
    await expect(button(page, T['viewer start'])).toBeVisible()
  } finally {
    await context.close()
  }
})

test('a new device that taps "Cámara" streams, stores a code and shows the QR', async ({ page }) => {
  await page.goto('/app/')
  await button(page, T['viewer button']).click()
  await linkSheet(page).getByRole('button', { name: T['close'], exact: true }).click()
  await button(page, T['camera button']).click()
  await expect(page.getByText(T['home unpaired'])).toHaveCount(0)
  await expectStreaming(page, 0)
  const sheet = qrSheet(page)
  await expect(sheet).toBeVisible()
  await expect(sheet.getByText(T['qr scan'])).toBeVisible()
  const code = await storedCode(page)
  expect(isValidCode(code)).toBe(true)
  // The QR carries the link that opens the viewer with that code.
  expect(await sheet.locator('canvas').getAttribute('data-url')).toBe(shareUrl(page.url(), code!))
  // "Cerrar" closes it and streaming continues.
  await sheet.getByRole('button', { name: T['close'], exact: true }).click()
  await expect(sheet).toBeHidden()
  await expectStreaming(page, 0)
  // With the code already created, entering "Cámara" again doesn't open the QR by itself.
  await button(page, T['back']).click()
  await expect(button(page, T['unpair button'])).toBeVisible()
  await button(page, T['camera button']).click()
  await expectStreaming(page, 0)
  await expect(sheet).toBeHidden()
  expect(await storedCode(page)).toBe(code)
})

test('if camera permission is denied, the error shows and the QR doesn\'t open', async ({ browser }) => {
  // A regular phone: with no image, the empty card doesn't push the notice off screen.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  try {
    await context.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
    })
    const page = await context.newPage()
    await page.goto('/app/')
    await button(page, T['camera button']).click()
    // The pill says "Detenida" and the reason shows in a notice card.
    await expect(page.locator('.status')).toHaveText(T['camera stopped'])
    await expect(page.locator('.notice').getByText(T['NotAllowedError'], { exact: true })).toBeVisible()
    await page.waitForTimeout(500)
    await expect(qrSheet(page)).toBeHidden()
    // The pill, the notice and the tray fit without scrolling.
    await expect(page.locator('.status')).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.notice').getByText(T['NotAllowedError'], { exact: true })).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.camera-tray')).toBeInViewport({ ratio: 1 })
    // The notice is an alert, in plain words, with "Reintentar"; the error's name is only in "Detalles técnicos".
    await expect(page.getByRole('alert').filter({ hasText: T['NotAllowedError'] })).toBeVisible()
    await expect(button(page, T['try again'])).toBeInViewport({ ratio: 1 })
    expect(await page.locator('.notice').allTextContents()).not.toContainEqual(expect.stringContaining('NotAllowedError'))
    await openTech(page)
    await expect(page.locator('details.tech')).toContainText(fill(T['diag capture error'], { name: 'NotAllowedError (no)' }))
  } finally {
    await context.close()
  }
})

test('if the camera can\'t start, "Reintentar" tries again and, if it works, it streams', async ({ browser }) => {
  const context = await browser.newContext()
  try {
    // The first getUserMedia fails as if another app had the camera; the next ones work as usual.
    await context.addInitScript(() => {
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
      let calls = 0
      navigator.mediaDevices.getUserMedia = (constraints) =>
        ++calls === 1 ? Promise.reject(new DOMException('Could not start video source', 'NotReadableError')) : real(constraints)
    })
    const page = await context.newPage()
    await page.goto('/app/')
    await button(page, T['camera button']).click()
    await expect(page.locator('.status')).toHaveText(T['camera stopped'])
    await expect(page.getByRole('alert').filter({ hasText: T['NotReadableError'] })).toBeVisible()
    await button(page, T['try again']).click()
    await expectStreaming(page, 0)
    await expect(page.locator('.notice-error:not([hidden])')).toHaveCount(0)
    // Streaming again: the old error is no longer in "Detalles técnicos".
    await expect(page.getByText(/^Error de captura: /)).toBeHidden()
  } finally {
    await context.close()
  }
})

test('without getUserMedia (an old browser), the camera says in plain words to open the page in Safari or Chrome', async ({ browser }) => {
  const context = await browser.newContext()
  try {
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true })
    })
    const page = await context.newPage()
    await page.goto('/app/')
    await button(page, T['camera button']).click()
    await expect(page.getByRole('alert').filter({ hasText: T['NotSupportedError'] })).toBeVisible()
    await expect(page.locator('.status')).toHaveText(T['camera stopped'])
  } finally {
    await context.close()
  }
})

test('each screen is a main landmark with its <h1>, which takes the focus, and its own tab title', async ({ page }) => {
  await page.goto(`/app/#house=${generateCode()}`)
  // Home: the visible title.
  await expect(page).toHaveTitle(T['title'])
  await expect(page.getByRole('main')).toHaveCount(1)
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText(T['title'])
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()

  await button(page, T['viewer button']).click()
  await expect(page).toHaveTitle(`${T['viewer button']} · ${T['title']}`)
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: T['viewer button'] })).toBeFocused()
  // The status pill is a status region: a screen reader hears "Buscando la cámara…" and what follows.
  await button(page, T['viewer start']).click()
  await expect(page.getByRole('status').filter({ hasText: T['viewer searching'] })).toBeVisible()

  await button(page, T['back']).click()
  await expect(page).toHaveTitle(T['title'])
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()

  await button(page, T['camera button']).click()
  await expect(page).toHaveTitle(`${T['camera button']} · ${T['title']}`)
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: T['camera button'] })).toBeFocused()
  await expect(page.getByRole('status').filter({ hasText: T['camera streaming'] })).toBeVisible()
})

test('while the camera opens, the pill doesn\'t say "Detenida"', async ({ browser }) => {
  const context = await browser.newContext()
  try {
    // getUserMedia that never finishes: the first capture attempt doesn't resolve.
    await context.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => new Promise(() => {})
    })
    const page = await context.newPage()
    await page.goto('/app/')
    await button(page, T['camera button']).click()
    await expect(page.locator('.status')).toHaveText(T['camera starting'])
    await page.waitForTimeout(1500)
    await expect(page.locator('.status')).toHaveText(T['camera starting'])
    await expect(page.getByText(T['camera stopped'], { exact: true })).toHaveCount(0)
    // No capture notice (the screen-on one may show: headless Chromium refuses it).
    await expect(page.locator('.notice-error:not([hidden])')).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test('without localStorage, "Cámara" works just the same with the code in memory', async ({ browser }) => {
  const context = await browser.newContext()
  try {
    await context.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('blocked', 'SecurityError')
        },
      })
    })
    const page = await context.newPage()
    await page.goto('/app/')
    await button(page, T['camera button']).click()
    await expectStreaming(page, 0)
    await expect(qrSheet(page)).toBeVisible()
    expect(await qrSheet(page).locator('canvas').getAttribute('data-url')).toMatch(/#house=[a-z2-9]{20}&mode=view$/)
  } finally {
    await context.close()
  }
})

test('an old link (#casa=…, no mode) is stored, cleared from the address bar and leaves you at home', async ({ page }) => {
  await page.goto('/app/#casa=abcdefghjkmnpqrstuvw')
  await expect(button(page, T['camera button'])).toBeVisible()
  expect(page.url()).not.toContain('casa=')
  await page.reload()
  await expect(button(page, T['camera button'])).toBeVisible()
  await expect(button(page, T['viewer button'])).toBeVisible()
  await expect(button(page, T['unpair button'])).toBeVisible()
})

test('the QR link opens the viewer directly', async ({ page }) => {
  const code = generateCode()
  await page.goto(`/app/#house=${code}&mode=view`)
  await expect(button(page, T['viewer start'])).toBeVisible()
  expect(page.url()).not.toContain('house=')
  expect(await storedCode(page)).toBe(code)
})

test('an old QR link (#casa=…&modo=ver) still opens the viewer directly', async ({ page }) => {
  const code = generateCode()
  await page.goto(`/app/#casa=${code}&modo=ver`)
  await expect(button(page, T['viewer start'])).toBeVisible()
  expect(page.url()).not.toContain('casa=')
  expect(await storedCode(page)).toBe(code)
})

// Safari (Audio Session API): with the audio session set to "playback", asking for the mic fails with
// InvalidStateError. The viewer sets it like that so the silent switch doesn't mute the alarm; on leaving
// it has to restore it, or the same phone can no longer act as a camera without reloading the page.
test('after being a viewer, the same device can act as a camera', async ({ page }) => {
  await page.addInitScript(() => {
    const session = { type: 'auto' }
    Object.defineProperty(navigator, 'audioSession', { value: session, configurable: true })
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = (constraints) =>
      constraints?.audio && session.type !== 'auto' && session.type !== 'play-and-record'
        ? Promise.reject(new DOMException('The audio session does not allow capture', 'InvalidStateError'))
        : real(constraints)
  })
  const sessionType = () => page.evaluate(() => (navigator as unknown as { audioSession: { type: string } }).audioSession.type)
  await page.goto(`/app/#house=${generateCode()}&mode=view`)
  await button(page, T['viewer start']).click()
  expect(await sessionType()).toBe('playback')
  await button(page, T['back']).click()
  expect(await sessionType()).toBe('auto')
  await button(page, T['camera button']).click()
  await expectStreaming(page, 0)
})

test('mode=view with an invalid code or no code leaves you at home (also the legacy modo=ver)', async ({ page }) => {
  for (const hash of ['#house=nope&mode=view', '#mode=view', '#casa=nope&modo=ver', '#modo=ver']) {
    // From another page: otherwise, changing only the fragment doesn't reload the app.
    await page.goto('about:blank')
    await page.goto(`/app/${hash}`)
    await expect(button(page, T['camera button'])).toBeVisible()
    await expect(button(page, T['viewer start'])).toHaveCount(0)
    expect(page.url()).not.toMatch(/mode=|modo=/)
  }
  expect(await storedCode(page)).toBeNull()
})

test('unpairing asks for confirmation in a sheet: "Cancelar" keeps the code and "Desvincular" deletes it; it explains what this device forgets', async ({ page }) => {
  const code = generateCode()
  await page.goto(`/app/#house=${code}`)
  // No more browser confirm(): if one showed up, the test fails.
  page.on('dialog', (d) => {
    throw new Error(`unexpected browser dialog: ${d.message()}`)
  })
  const sheet = page.getByRole('dialog', { name: T['unpair title'] })
  await expect(sheet).toHaveCount(0)
  await button(page, T['unpair button']).click()
  await expect(sheet).toBeVisible()
  await expect(sheet).toContainText(T['unpair title'])
  await expect(sheet).toContainText(T['unpair confirm'])
  await expect(sheet).toContainText(T['unpair note'])
  await expect(sheet.locator('.sheet-note')).toHaveText(T['unpair note'])
  await sheet.getByRole('button', { name: T['cancel'], exact: true }).click()
  await expect(sheet).toBeHidden()
  expect(await storedCode(page)).toBe(code)
  await expect(button(page, T['qr button'])).toBeVisible()

  await button(page, T['unpair button']).click()
  await expect(sheet).toBeVisible()
  await sheet.getByRole('button', { name: T['unpair confirm button'], exact: true }).click()
  await expect(button(page, T['unpair button'])).toHaveCount(0)
  await expect(button(page, T['qr button'])).toHaveCount(0)
  expect(await storedCode(page)).toBeNull()
  await button(page, T['viewer button']).click()
  await expect(page.getByText(T['home unpaired'])).toBeVisible()
})

test('on home, "Añadir espectador" opens the QR in a sheet; tapping outside closes it without pressing what is underneath', async ({ page }) => {
  const code = generateCode()
  await page.goto(`/app/#house=${code}`)
  const sheet = page.getByRole('dialog', { name: T['qr title'] })
  await expect(sheet).toHaveCount(0)
  // Where "Espectador" is: the open sheet covers it with the dimmed backdrop.
  const under = (await button(page, T['viewer button']).boundingBox())!
  await button(page, T['qr button']).click()
  await expect(sheet).toBeVisible()
  await expect(sheet.getByText(T['qr scan'])).toBeVisible()
  expect(await sheet.locator('canvas').getAttribute('data-url')).toBe(shareUrl(page.url(), code))
  // "Cerrar" closes it.
  await sheet.getByRole('button', { name: T['close'], exact: true }).click()
  await expect(sheet).toBeHidden()
  // A tap outside the sheet, right over "Espectador", closes it and doesn't open the viewer.
  await button(page, T['qr button']).click()
  await expect(sheet).toBeVisible()
  await page.mouse.click(under.x + under.width / 2, under.y + under.height / 2)
  await expect(sheet).toBeHidden()
  await page.waitForTimeout(300)
  await expect(button(page, T['viewer start'])).toHaveCount(0)
  await expect(page.locator('video')).toHaveCount(0)
  await expect(button(page, T['viewer button'])).toBeVisible()
})

// On closing, a sheet stops being open at once (nothing inert, taps go through) and only the painting
// waits: the layer carries `closing` and is hidden when the exit finishes.
test('on closing a sheet, what is behind works at once and the layer hides when the exit finishes', async ({ page }) => {
  await page.goto(`/app/#house=${generateCode()}`)
  const sheet = qrSheet(page)
  const layer = page.locator('.sheet-layer').filter({ has: page.locator('.sheet-title', { hasText: T['qr title'] }) })
  const under = (await button(page, T['viewer button']).boundingBox())!
  await button(page, T['qr button']).click()
  await expect(sheet).toBeVisible()
  // At the same instant as the tap on "Cerrar".
  const right = await page.evaluate(
    ({ x, y, close }) => {
      const layer = document.querySelector<HTMLElement>('.sheet-layer:not([hidden])')!
      ;[...layer.querySelectorAll('button')].find((b) => b.textContent === close)!.click()
      const hit = document.elementFromPoint(x, y)
      return {
        hidden: layer.hidden,
        closing: layer.classList.contains('closing'),
        inert: [...document.querySelectorAll('[inert]')].filter((e) => e !== layer).length,
        hitsViewer: hit?.closest('button')?.getAttribute('aria-labelledby') === 'setup-viewer-title',
      }
    },
    { x: under.x + under.width / 2, y: under.y + under.height / 2, close: T['close'] },
  )
  expect(right).toEqual({ hidden: false, closing: true, inert: 0, hitsViewer: true })
  await expect(layer).toBeHidden()
  await expect(layer).not.toHaveClass(/closing/)
  // Opening it again, it enters as usual.
  await button(page, T['qr button']).click()
  await expect(sheet).toBeVisible()
  await expect(layer).not.toHaveClass(/closing/)
  // "Cerrar" and, without waiting for the exit to finish, what is behind: the footer's "Desvincular" opens its sheet.
  await sheet.getByRole('button', { name: T['close'], exact: true }).click()
  await button(page, T['unpair button']).click({ timeout: 150 })
  await expect(page.getByRole('dialog', { name: T['unpair title'] })).toBeVisible()
  await expect(layer).toBeHidden()
})

test('opening a sheet during its exit leaves it open', async ({ page }) => {
  await page.goto(`/app/#house=${generateCode()}`)
  const sheet = qrSheet(page)
  await button(page, T['qr button']).click()
  await expect(sheet).toBeVisible()
  const state = await page.evaluate(
    ({ close, share }) => {
      const layer = document.querySelector<HTMLElement>('.sheet-layer:not([hidden])')!
      ;[...layer.querySelectorAll('button')].find((b) => b.textContent === close)!.click()
      ;[...document.querySelectorAll('button')].find((b) => b.textContent === share)!.click()
      return { hidden: layer.hidden, closing: layer.classList.contains('closing'), screenInert: document.querySelector('.screen')!.hasAttribute('inert') }
    },
    { close: T['close'], share: T['qr button'] },
  )
  expect(state).toEqual({ hidden: false, closing: false, screenInert: true })
  await page.waitForTimeout(800) // past the exit and its fallback
  await expect(sheet).toBeVisible()
  expect(await page.locator('.screen').evaluate((el) => el.hasAttribute('inert'))).toBe(true)
})

test('without motion, a sheet hides the moment it is closed', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`/app/#house=${generateCode()}`)
  await button(page, T['qr button']).click()
  await expect(qrSheet(page)).toBeVisible()
  const hidden = await page.evaluate((close) => {
    const layer = document.querySelector<HTMLElement>('.sheet-layer:not([hidden])')!
    ;[...layer.querySelectorAll('button')].find((b) => b.textContent === close)!.click()
    return layer.hidden && !layer.classList.contains('closing')
  }, T['close'])
  expect(hidden).toBe(true)
})

// Real touches (CDP): the finger goes down from (x, y0) through `points` (px downwards; negative,
// upwards), with `pauseMs` between moves (short = fast gesture).
async function swipe(page: Page, x: number, y0: number, points: number[], pauseMs: number) {
  const cdp = await page.context().newCDPSession(page)
  const at = (dy: number) => [{ x, y: y0 + dy, id: 1 }]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
  for (const dy of points) {
    await page.waitForTimeout(pauseMs)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(dy) })
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await cdp.detach()
}

// Each touch move: whether someone (the sheet drag) took it, without scrolling or reloading.
const recordTouchMoves = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { moves: boolean[] }
    w.moves = []
    document.addEventListener('touchmove', (e) => w.moves.push(e.defaultPrevented))
  })
const touchMoves = (page: Page) => page.evaluate(() => (window as unknown as { moves: boolean[] }).moves.splice(0))

test('the sheet closes by dragging it down; a short drag leaves it and presses nothing', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } })
  try {
    const page = await context.newPage()
    await page.goto(`/app/#house=${generateCode()}`)
    const sheet = qrSheet(page)
    await recordTouchMoves(page)

    // Short (40 px) and slow, starting on "Cerrar": it goes back into place and "Cerrar" isn't pressed.
    await button(page, T['qr button']).click()
    await expect(sheet).toBeVisible()
    await page.waitForTimeout(700) // past the entrance
    const close = (await sheet.getByRole('button', { name: T['close'], exact: true }).boundingBox())!
    await swipe(page, close.x + close.width / 2, close.y + close.height / 2, [10, 20, 30, 40], 60)
    await page.waitForTimeout(600)
    await expect(sheet).toBeVisible()
    expect(await sheet.evaluate((el) => getComputedStyle(el).transform)).toBe('none')
    expect(await touchMoves(page)).toContain(true)

    // Long (150 px) and slow, from the grab handle: it closes, without the browser seeing the drag and
    // without pressing what was underneath.
    const top = (await sheet.boundingBox())!
    await swipe(page, top.x + top.width / 2, top.y + 10, [30, 60, 90, 120, 150], 60)
    await expect(sheet).toBeHidden()
    const moves = await touchMoves(page)
    expect(moves.slice(1)).not.toContain(false) // the first one, within the slop, doesn't belong to anyone yet
    await page.waitForTimeout(300)
    await expect(button(page, T['viewer start'])).toHaveCount(0)
    await expect(button(page, T['qr button'])).toBeVisible()

    // A fast downward gesture, even under 90 px, also closes it.
    await button(page, T['qr button']).click()
    await expect(sheet).toBeVisible()
    await page.waitForTimeout(700)
    const again = (await sheet.boundingBox())!
    await swipe(page, again.x + again.width / 2, again.y + 10, [40, 80], 0)
    await expect(sheet).toBeHidden()
  } finally {
    await context.close()
  }
})

test('a sheet taller than the screen scrolls with the finger and doesn\'t close while not at the top', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 844, height: 390 } })
  try {
    const page = await context.newPage()
    await page.goto(`/app/#house=${generateCode()}`)
    const sheet = qrSheet(page)
    await button(page, T['qr button']).click()
    await expect(sheet).toBeVisible()
    await page.waitForTimeout(700)
    expect(await sheet.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
    const box = (await sheet.boundingBox())!
    // Upwards: scrolls the content.
    await swipe(page, box.x + box.width / 2, box.y + box.height - 40, [-30, -60, -90, -120, -150], 30)
    await expect.poll(() => sheet.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    await page.waitForTimeout(500)
    await expect(sheet).toBeVisible()
    // With the content scrolled, moving the finger down brings it back to the top and doesn't close the sheet.
    await swipe(page, box.x + box.width / 2, box.y + 40, [30, 60, 90, 120, 150], 30)
    await page.waitForTimeout(500)
    await expect(sheet).toBeVisible()
    expect(await sheet.evaluate((el) => getComputedStyle(el).transform)).toBe('none')
  } finally {
    await context.close()
  }
})

test('the QR sheet lets you copy the link; if the browser doesn\'t allow it, it shows it to copy by hand', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const code = generateCode()
  await page.goto(`/app/#house=${code}`)
  const link = shareUrl(page.url(), code)
  const sheet = qrSheet(page)
  const inSheet = (name: string) => sheet.getByRole('button', { name, exact: true })

  await button(page, T['qr button']).click()
  await inSheet(T['qr copy']).click()
  await expect(inSheet(T['qr copied'])).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link)
  await expect(sheet.getByRole('textbox', { name: T['qr link'] })).toBeHidden()

  // On reopening, the button says "Copiar enlace" again. Now the browser doesn't allow copying.
  await inSheet(T['close']).click()
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new DOMException('no', 'NotAllowedError'))
  })
  await button(page, T['qr button']).click()
  await inSheet(T['qr copy']).click()
  await expect(sheet.getByRole('textbox', { name: T['qr link'] })).toHaveValue(link)
  await expect(sheet.getByText(T['qr copy manually'])).toBeVisible()
  await expect(inSheet(T['qr copy'])).toBeVisible()
})

test('on a narrow phone (320×568) home doesn\'t scroll sideways or clip labels', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 2 })
  try {
    const page = await context.newPage()
    const noSideScroll = () => noSideScrollOf(page)
    const clipped = () => clippedLabels(page)
    await page.goto('/app/')
    await expect(button(page, T['viewer button'])).toBeVisible()
    // Unpaired, with the steps: nothing sideways, and everything is reachable by scrolling #app.
    await expect(steps(page)).toBeVisible()
    expect(await noSideScroll()).toBe(true)
    expect(await clipped()).toEqual([])
    for (const target of [steps(page), button(page, T['viewer button']), button(page, T['camera button']), button(page, T['help link'])]) {
      await target.scrollIntoViewIfNeeded()
      await expect(target).toBeInViewport({ ratio: 1 })
    }
    await button(page, T['viewer button']).click()
    await expect(page.getByText(T['home unpaired'])).toBeVisible()
    expect(await noSideScroll()).toBe(true)
    expect(await clipped()).toEqual([])

    // From another page: otherwise, changing only the fragment doesn't reload the app.
    await page.goto('about:blank')
    await page.goto(`/app/#house=${generateCode()}`)
    await expect(button(page, T['unpair button'])).toBeVisible()
    expect(await noSideScroll()).toBe(true)
    expect(await clipped()).toEqual([])
    // The footer (four links in two rows) may wrap onto more lines, but not overflow.
    for (const name of [T['qr button'], T['unpair button'], T['help link'], T['privacy link']]) {
      await button(page, name).scrollIntoViewIfNeeded()
      await expect(button(page, name)).toBeInViewport({ ratio: 1 })
    }
    await button(page, T['qr button']).click()
    await expect(page.getByRole('dialog', { name: T['qr title'] })).toBeVisible()
    expect(await noSideScroll()).toBe(true)
    expect(await clipped()).toEqual([])
    await page.getByRole('button', { name: T['close'], exact: true }).click()
    await button(page, T['unpair button']).click()
    await expect(page.getByRole('dialog', { name: T['unpair title'] })).toBeVisible()
    expect(await noSideScroll()).toBe(true)
    expect(await clipped()).toEqual([])
  } finally {
    await context.close()
  }
})

test('with the QR link, a new device watches another brand-new one used as a camera', async ({ browser }) => {
  const cameraContext = await browser.newContext()
  const viewerContext = await browser.newContext()
  try {
    const camera = await cameraContext.newPage()
    await camera.goto('/app/')
    await button(camera, T['camera button']).click()
    await expect(qrSheet(camera)).toBeVisible()
    const link = await qrSheet(camera).locator('canvas').getAttribute('data-url')
    expect(link).toContain('&mode=view')
    const viewer = await viewerContext.newPage()
    await viewer.goto(link!)
    await button(viewer, T['viewer start']).click()
    await expect(viewer.getByText(T['viewer live'])).toBeVisible({ timeout: 60_000 })
    await expectStreaming(camera, 1)
  } finally {
    await cameraContext.close()
    await viewerContext.close()
  }
})

type Pages = { code: string; camera: Page; viewer: Page; failure(what: string): Promise<Error> }

// A taps "Cámara" and B taps "Espectador" and "Toca para ver", with the same pairing code (a link without `mode`).
// `prepareViewer` runs before B loads the page.
async function withHouse(browser: Browser, body: (p: Pages) => Promise<void>, prepareViewer?: (b: BrowserContext) => Promise<unknown>) {
  // A new code on every run, so as not to share a room with someone else on the public relays.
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
    const shown = await viewer.locator('#app').innerText().catch(() => '(no text)')
    const cameraShown = await camera.locator('#app').innerText().catch(() => '(no text)')
    return new Error(
      `${what}\nB shows: ${JSON.stringify(shown)}\nA shows: ${JSON.stringify(cameraShown)}\nConsole:\n${logs.slice(-30).join('\n')}`,
    )
  }

  try {
    await camera.goto(`/app/#house=${code}`)
    await button(camera, T['camera button']).click()
    await viewer.goto(`/app/#house=${code}`)
    await button(viewer, T['viewer button']).click()
    await button(viewer, T['viewer start']).click()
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
    throw await failure('B gets no video from A within 60 s.')
  }
}

// On B, the candidates that actually reach the browser's RTCPeerConnection (already filtered).
const recordRemoteCandidates = (context: BrowserContext) =>
  context.addInitScript(() => {
    const w = window as unknown as { remoteCandidates: string[] }
    w.remoteCandidates = []
    const P = RTCPeerConnection.prototype
    const add = P.addIceCandidate as (c?: unknown) => Promise<void>
    P.addIceCandidate = function (this: RTCPeerConnection, c?: RTCIceCandidateInit | null) {
      if (c?.candidate) w.remoteCandidates.push(c.candidate)
      return add.call(this, c)
    } as typeof P.addIceCandidate
    const setRemote = P.setRemoteDescription as (d: RTCSessionDescriptionInit) => Promise<void>
    P.setRemoteDescription = function (this: RTCPeerConnection, d: RTCSessionDescriptionInit) {
      for (const line of (d.sdp ?? '').split(/\r?\n/)) if (line.startsWith('a=candidate:')) w.remoteCandidates.push(line)
      return setRemote.call(this, d)
    }
  })

test('a viewer watches the camera', async ({ browser }, testInfo) => {
  await withHouse(
    browser,
    async (p) => {
      await expectVideo(p)
      // With visible IP addresses, the route is checked; with mDNS names (".local") the browser hides them
      // in the stats and the line says "sin comprobar" (unverified).
      const mdns = testInfo.project.name === 'chromium-mdns'
      const verdict = mdns ? 'sin comprobar' : 'solo red local'
      try {
        await expect(p.viewer.locator('.diag')).toContainText(verdict, { timeout: 15_000 })
        await expect(p.viewer.locator('.diag')).not.toContainText('NO es solo red local')
      } catch {
        throw await p.failure(`B's diagnostic line doesn't say "${verdict}".`)
      }
      // Over the video, the network pill says it briefly; the "Ruta: …" line shows when it is tapped.
      const net = p.viewer.locator('.net')
      await expect(net).toBeVisible()
      await expect(net).toHaveText(T[routeBadge(mdns ? null : true).key])
      await expect(p.viewer.locator('.diag')).toBeHidden()
      await net.click()
      await expect(p.viewer.locator('.diag')).toBeVisible()
      await expect(p.viewer.locator('.diag')).toHaveText(/^Ruta: /)
      await net.click()
      await expect(p.viewer.locator('.diag')).toBeHidden()
      // A only offered, and B only accepted, local network host candidates.
      const remote = await p.viewer.evaluate(() => (window as unknown as { remoteCandidates: string[] }).remoteCandidates)
      expect(remote.length).toBeGreaterThan(0)
      expect(remote.filter((c) => !isLanCandidate(c))).toEqual([])
      testInfo.annotations.push({ type: 'candidates from A on B', description: [...new Set(remote)].join(' | ') })
      // The sound bars pick up the beep of Chromium's fake mic. The beep is short: the history is checked
      // (each bar, the maximum of its half second), not the level at this instant.
      const meter = p.viewer.getByRole('meter', { name: T['noise level'] })
      await expect(meter).toBeVisible()
      const loudest = () =>
        meter.evaluate((el) => Math.max(...[...el.querySelectorAll('[data-level]')].map((bar) => Number(bar.getAttribute('data-level')))))
      await expect.poll(loudest, { timeout: 10_000 }).toBeGreaterThan(0.2)
      // The brightness is applied to the video and remembered.
      await p.viewer.getByLabel(T['brightness']).fill('250')
      expect(await p.viewer.evaluate(() => getComputedStyle(document.querySelector('video')!).filter)).toBe('brightness(2.5)')
      expect(await p.viewer.evaluate(() => localStorage.getItem('bm.brightness'))).toBe('250')
    },
    recordRemoteCandidates,
  )
})

test('from "En directo", Volver goes to the home screen', async ({ browser }) => {
  await withHouse(browser, async (p) => {
    await expectVideo(p)
    await expect(p.viewer.getByText(T['viewer live'])).toBeVisible()
    await button(p.viewer, T['back']).click()
    await expect(button(p.viewer, T['camera button'])).toBeVisible()
    await expect(button(p.viewer, T['viewer button'])).toBeVisible()
    await expect(p.viewer.locator('video')).toHaveCount(0)
  })
})

test('before the first "Toca para ver", one line says the tap turns on the sound and the alarm, and another that it is an aid', async ({ page }) => {
  await page.goto(`/app/#house=${generateCode()}`)
  await button(page, T['viewer button']).click()
  const tap = button(page, T['viewer start'])
  await expect(tap).toBeVisible()
  // The browser's help goes inside the first line: on its own, only if another tap is needed later.
  await expect(page.getByText(T['viewer start help'], { exact: true })).toBeHidden()
  await expect(page.getByText(T['viewer start notice'], { exact: true })).toBeVisible()
  await expect(aidNotice(page)).toBeVisible()
  await tap.click()
  await expect(tap).toBeHidden()
  await expect(page.getByText(T['viewer start notice'], { exact: true })).toHaveCount(0)
  await expect(aidNotice(page)).toHaveCount(0)
})

// Whoever arrives through the QR doesn't see home: the aid notice, in the tap box, also on a narrow
// and landscape phone (no video yet: the empty card, at 3 / 4).
test('through the QR link, before the tap, the aid notice fits in 320×568 and in 844×390', async ({ browser }) => {
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 844, height: 390 },
  ]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2 })
    try {
      const page = await context.newPage()
      await page.goto(`/app/#house=${generateCode()}&mode=view`)
      const tap = button(page, T['viewer start'])
      await expect(tap).toBeVisible()
      expect(await noSideScrollOf(page)).toBe(true)
      expect(await clippedLabels(page)).toEqual([])
      // The button and the lines, inside the card and not overlapping.
      const feed = (await page.locator('.feed').boundingBox())!
      const parts = [tap, page.getByText(T['viewer start notice'], { exact: true }), aidNotice(page)]
      const boxes = []
      for (const part of parts) {
        await expect(part).toBeVisible()
        boxes.push((await part.boundingBox())!)
      }
      for (const b of boxes) {
        expect(b.y).toBeGreaterThanOrEqual(feed.y)
        expect(b.y + b.height).toBeLessThanOrEqual(feed.y + feed.height + 0.5)
      }
      for (let i = 1; i < boxes.length; i++) expect(boxes[i].y).toBeGreaterThanOrEqual(boxes[i - 1].y + boxes[i - 1].height - 0.5)
    } finally {
      await context.close()
    }
  }
})

test('the video isn\'t cropped and the viewer fits on a narrow and a landscape phone', async ({ browser }) => {
  await withHouse(browser, async (p) => {
    await expectVideo(p)
    await expect(p.viewer.getByText(T['viewer live'])).toBeVisible({ timeout: 15_000 })
    // The video box has the aspect ratio of the incoming video (within 2 %).
    const mismatch = () =>
      p.viewer.evaluate(() => {
        const video = document.querySelector('video')!
        const box = video.getBoundingClientRect()
        return Math.abs(box.width / box.height / (video.videoWidth / video.videoHeight) - 1)
      })
    await expect.poll(mismatch).toBeLessThan(0.02)

    // Narrow phone: nothing scrolls sideways or gets clipped.
    await p.viewer.setViewportSize({ width: 320, height: 568 })
    await expect(p.viewer.locator('video')).toBeVisible()
    expect(await noSideScrollOf(p.viewer)).toBe(true)
    expect(await clippedLabels(p.viewer)).toEqual([])
    expect(await mismatch()).toBeLessThan(0.02)

    // Landscape phone: the video shows, with no sideways scroll, and the tray is reachable.
    await p.viewer.setViewportSize({ width: 844, height: 390 })
    await expect(p.viewer.locator('video')).toBeInViewport()
    expect(await noSideScrollOf(p.viewer)).toBe(true)
    expect(await clippedLabels(p.viewer)).toEqual([])
    expect(await mismatch()).toBeLessThan(0.02)
    await button(p.viewer, T['night button']).scrollIntoViewIfNeeded()
    await expect(button(p.viewer, T['night button'])).toBeInViewport()
    await expect(p.viewer.getByLabel(T['brightness'])).toBeVisible()
  })
})

test('without Promise.withResolvers, AbortSignal.any or Set.difference (Safari 16.4–17.3) it also connects', async ({ browser }) => {
  // B loads without those three functions, as on an iPhone with iOS 16.4: the ones in src/polyfills.ts apply.
  const oldSafari = (context: BrowserContext) =>
    context.addInitScript(() => {
      const w = window as unknown as { missing: boolean[] }
      delete (Promise as unknown as Record<string, unknown>).withResolvers
      delete (AbortSignal as unknown as Record<string, unknown>).any
      delete (Set.prototype as unknown as Record<string, unknown>).difference
      w.missing = ['withResolvers' in Promise, 'any' in AbortSignal, 'difference' in Set.prototype]
    })
  await withHouse(
    browser,
    async (p) => {
      expect(await p.viewer.evaluate(() => (window as unknown as { missing: boolean[] }).missing)).toEqual([false, false, false])
      await expectVideo(p)
      await expect(p.viewer.getByText(T['viewer live'])).toBeVisible({ timeout: 15_000 })
      // The ones there now are ours.
      const ours = await p.viewer.evaluate(() => [
        'withResolvers' in Promise && !/native code/.test(String((Promise as unknown as Record<string, unknown>).withResolvers)),
        'any' in AbortSignal && !/native code/.test(String((AbortSignal as unknown as Record<string, unknown>).any)),
        'difference' in Set.prototype && !/native code/.test(String((Set.prototype as unknown as Record<string, unknown>).difference)),
      ])
      expect(ours).toEqual([true, true, true])
    },
    oldSafari,
  )
})

test('if play() fails, it doesn\'t say "En directo" and another tap retries it', async ({ browser }) => {
  // B rejects the first play() of the <audio> with the stream, as iOS does when there was no tap.
  // (The <video> is muted: its play() doesn't decide "En directo".)
  const rejectFirstPlay = async (context: BrowserContext) =>
    context.addInitScript(() => {
      let rejections = 1
      const play = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        if (this instanceof HTMLAudioElement && this.srcObject && rejections > 0) {
          rejections--
          // As on iOS without a tap: it doesn't start by itself through `autoplay` either.
          this.autoplay = false
          this.pause()
          return Promise.reject(new DOMException('blocked', 'NotAllowedError'))
        }
        return play.call(this)
      }
    })
  await withHouse(
    browser,
    async (p) => {
      try {
        await expect(button(p.viewer, T['viewer start'])).toBeVisible({ timeout: 60_000 })
      } catch {
        throw await p.failure('B doesn\'t show "Toca para ver" again after the rejected play().')
      }
      await expect(p.viewer.getByText(T['viewer live'])).toHaveCount(0)
      await expect(p.viewer.getByText(T['viewer start notice'], { exact: true })).toHaveCount(0)
      await expect(p.viewer.getByText(T['aid notice'], { exact: true })).toHaveCount(0)
      // Now, yes: the browser's help, on its own.
      await expect(p.viewer.getByText(T['viewer start help'], { exact: true })).toBeVisible()
      await button(p.viewer, T['viewer start']).click()
      await expect(p.viewer.getByText(T['viewer live'])).toBeVisible()
      await expect(button(p.viewer, T['viewer start'])).toBeHidden()
    },
    rejectFirstPlay,
  )
})

// On B: the oscillators that are sounding (started and not stopped) are counted, and `window.blockAudioPlay`
// makes the <audio>'s play() reject, as when another app or a call holds the sound.
// `window.flapAudioPlay`: the <audio>'s play() resolves, but the <audio> is paused again right away
// (a system that accepts play() and doesn't let it sound).
const countOscillatorsAndBlockable = async (context: BrowserContext) =>
  context.addInitScript(() => {
    const w = window as unknown as { oscillators: number; blockAudioPlay: boolean; flapAudioPlay: boolean }
    w.oscillators = 0
    w.blockAudioPlay = false
    w.flapAudioPlay = false
    const { start, stop } = OscillatorNode.prototype
    OscillatorNode.prototype.start = function (this: OscillatorNode, ...args: [number?]) {
      w.oscillators++
      return start.apply(this, args)
    }
    OscillatorNode.prototype.stop = function (this: OscillatorNode, ...args: [number?]) {
      w.oscillators--
      return stop.apply(this, args)
    }
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      if (this instanceof HTMLAudioElement && w.blockAudioPlay) return Promise.reject(new DOMException('busy', 'NotAllowedError'))
      if (this instanceof HTMLAudioElement && w.flapAudioPlay) {
        const played = play.call(this)
        played.then(
          () => this.pause(),
          () => {},
        )
        return played
      }
      return play.call(this)
    }
  })
const oscillators = (page: Page) => page.evaluate(() => (window as unknown as { oscillators: number }).oscillators)
const blockAudioPlay = (page: Page, on: boolean) =>
  page.evaluate((v) => void ((window as unknown as { blockAudioPlay: boolean }).blockAudioPlay = v), on)
const flapAudioPlay = (page: Page, on: boolean) =>
  page.evaluate((v) => void ((window as unknown as { flapAudioPlay: boolean }).flapAudioPlay = v), on)

// Once the red alert is over, nothing of it remains: neither the layer nor its states, nothing inert, no red background.
async function expectAlarmCleared(page: Page) {
  const alarm = page.locator('.alarm')
  await expect(alarm).toBeHidden()
  await expect(alarm).not.toHaveClass(/alarm-full/)
  await expect(alarm).not.toHaveClass(/alarm-banner/)
  expect(await page.locator('.screen').evaluate((el) => (el as HTMLElement).inert)).toBe(false)
  await expect(page.locator('#app')).not.toHaveClass(/no-signal/)
}

// From now on, every animation that starts inside the red alert: its name and when it ends (ms; Infinity
// if it repeats endlessly). Installed before the loss to see the opening from its first frame.
const recordAlarmAnimations = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { alarmAnimations: { name: string; end: number }[] }
    w.alarmAnimations = []
    document.addEventListener(
      'animationstart',
      (e) => {
        const target = e.target as Element
        if (!target.closest('.alarm')) return
        for (const a of target.getAnimations({ subtree: true }))
          if (a instanceof CSSAnimation && a.animationName === e.animationName)
            w.alarmAnimations.push({ name: a.animationName, end: Number(a.effect?.getComputedTiming().endTime) })
      },
      true,
    )
  })
const alarmAnimations = (page: Page) =>
  page.evaluate(() => (window as unknown as { alarmAnimations: { name: string; end: number }[] }).alarmAnimations)

test('if the system pauses the audio, it stops saying "En directo" and a tap resumes it', async ({ browser }) => {
  await withHouse(
    browser,
    async (p) => {
      await expectVideo(p)
      await expect(p.viewer.getByText(T['viewer live'])).toBeVisible({ timeout: 15_000 })
      // The sound goes through the <audio>, with the same stream; the <video> is muted.
      const media = await p.viewer.evaluate(() => {
        const video = document.querySelector('video')!
        const audio = document.querySelector('audio')!
        return { same: audio.srcObject === video.srcObject, videoMuted: video.muted, audioPaused: audio.paused }
      })
      expect(media).toEqual({ same: true, videoMuted: true, audioPaused: false })
      // Pausing only the audio is enough: even if the picture continues, the baby can't be heard. The system
      // doesn't give it back (play() rejected): the automatic retry fails and the button shows.
      await blockAudioPlay(p.viewer, true)
      await p.viewer.evaluate(() => document.querySelector('audio')!.pause())
      await expect(p.viewer.getByText(T['viewer live'])).toHaveCount(0)
      await expect(p.viewer.getByText(T['viewer searching'])).toHaveCount(0)
      await expect(button(p.viewer, T['viewer start'])).toBeVisible()
      // The first-time notice doesn't come back with the button.
      await expect(p.viewer.getByText(T['viewer start notice'], { exact: true })).toHaveCount(0)
      expect(await p.viewer.evaluate(() => document.querySelector('video')!.paused)).toBe(false)
      await blockAudioPlay(p.viewer, false)
      await button(p.viewer, T['viewer start']).click()
      await expect(p.viewer.getByText(T['viewer live'])).toBeVisible()
      await expect(button(p.viewer, T['viewer start'])).toBeHidden()
    },
    countOscillatorsAndBlockable,
  )
})

test('if the sound stays stopped for 5 s, red screen and alarm; when the sound comes back, it clears without a tap', async ({ browser }) => {
  await withHouse(
    browser,
    async (p) => {
      await expectVideo(p)
      await expect(p.viewer.getByText(T['viewer live'])).toBeVisible({ timeout: 15_000 })
      expect(await oscillators(p.viewer)).toBe(0)
      await blockAudioPlay(p.viewer, true)
      await p.viewer.evaluate(() => document.querySelector('audio')!.pause())
      try {
        await expect(p.viewer.getByText(T['reason sound-stopped'])).toBeVisible({ timeout: 10_000 })
      } catch {
        throw await p.failure('B doesn\'t show the sound-stopped reason within 10 s.')
      }
      await expect(p.viewer.getByText(T['viewer no signal'], { exact: true })).toBeVisible()
      expect(await oscillators(p.viewer)).toBe(1)
      // The system gives the sound back: the automatic retry recovers it, without a tap.
      await blockAudioPlay(p.viewer, false)
      // It comes back once it has been heard for AUDIO_OK_MS (2 s) in a row: retry (≤1 s) + 2 s + a tick.
      await expect(p.viewer.getByText(T['viewer live'])).toBeVisible({ timeout: 10_000 })
      await expect(p.viewer.getByText(T['viewer no signal'], { exact: true })).toBeHidden()
      expect(await oscillators(p.viewer)).toBe(0)
      await expectAlarmCleared(p.viewer)

      // A (muted) <video> paused by the system comes back by itself.
      await p.viewer.evaluate(() => document.querySelector('video')!.pause())
      await expect.poll(() => p.viewer.evaluate(() => document.querySelector('video')!.paused), { timeout: 5_000 }).toBe(false)
    },
    countOscillatorsAndBlockable,
  )
})

test('if play() is accepted but the system pauses the audio again, there is also an alarm after 5 s', async ({ browser }) => {
  await withHouse(
    browser,
    async (p) => {
      await expectVideo(p)
      await expect(p.viewer.getByText(T['viewer live'])).toBeVisible({ timeout: 15_000 })
      await flapAudioPlay(p.viewer, true)
      await p.viewer.evaluate(() => document.querySelector('audio')!.pause())
      try {
        await expect(p.viewer.getByText(T['reason sound-stopped'])).toBeVisible({ timeout: 10_000 })
      } catch {
        throw await p.failure('With play() accepted and the audio paused again, B doesn\'t show the sound-stopped reason within 10 s.')
      }
      expect(await oscillators(p.viewer)).toBe(1)
      // While it stays like this (the retry every second "sounds" again for an instant), never "En directo".
      const seen = await p.viewer.evaluate(
        (live) =>
          new Promise<boolean>((resolve) => {
            let shown = false
            const status = document.querySelector('.status')!
            const check = () => void (shown ||= status.textContent === live)
            const observer = new MutationObserver(check)
            observer.observe(status, { childList: true, characterData: true, subtree: true })
            setTimeout(() => {
              observer.disconnect()
              resolve(shown)
            }, 4000)
          }),
        T['viewer live'],
      )
      expect(seen).toBe(false)
      await expect(p.viewer.getByText(T['reason sound-stopped'])).toBeVisible()
      // When the sound stays, "En directo" comes back without a tap.
      await flapAudioPlay(p.viewer, false)
      await expect(p.viewer.getByText(T['viewer live'])).toBeVisible({ timeout: 10_000 })
      expect(await oscillators(p.viewer)).toBe(0)
      await expectAlarmCleared(p.viewer)
    },
    countOscillatorsAndBlockable,
  )
})

test('night mode turns on and off according to what the camera says', async ({ browser }) => {
  await withHouse(browser, async (p) => {
    await expectVideo(p)
    await expect(p.viewer.getByText(T['viewer live'])).toBeVisible({ timeout: 15_000 })
    await expect(p.viewer.getByText(T['night off'])).toBeVisible()
    // The camera says which controls it offers (in "Detalles técnicos").
    await openTech(p.camera)
    await expect(p.camera.getByText(/^Controles de cámara: /)).toBeVisible()
    const filter = () => p.viewer.evaluate(() => getComputedStyle(document.querySelector('video')!).filter)
    const stored = () => p.viewer.evaluate(() => localStorage.getItem('bm.brightness'))
    const slider = p.viewer.getByLabel(T['brightness'])
    // The earlier brightness, chosen by the user.
    await slider.fill('120')
    expect(await filter()).toBe('brightness(1.2)')

    await button(p.viewer, T['night button']).click()
    try {
      await expect(p.viewer.getByText(T['night on'])).toBeVisible({ timeout: 10_000 })
    } catch {
      throw await p.failure('B doesn\'t show "Modo noche: activado" within 10 s.')
    }
    // The brightness goes up to 200 for night mode, but that isn't stored.
    expect(await filter()).toBe('brightness(2) contrast(1.3)')
    await expect(slider).toHaveValue('200')
    expect(await stored()).toBe('120')
    await expect(p.viewer.getByText(T['night unsupported'])).toBeHidden()
    // The real camera dropped to 5 fps (and didn't lose the resolution asked for when it opened).
    const settings = () =>
      p.camera.evaluate(() => {
        const s = (document.querySelector('video')!.srcObject as MediaStream).getVideoTracks()[0].getSettings()
        return { frameRate: s.frameRate, width: s.width }
      })
    expect(await settings()).toEqual({ frameRate: 5, width: 1280 })
    // At 5 fps the capture watchdog (5 s without progress = stopped) doesn't fire.
    await p.viewer.waitForTimeout(STALL_MS + 2000)
    await expectStreaming(p.camera, 1)
    await expect(p.viewer.getByText(T['viewer live'])).toBeVisible()
    expect((await settings()).frameRate).toBe(5)

    // What the user moves with night mode on is stored.
    await slider.fill('300')
    expect(await filter()).toBe('brightness(3) contrast(1.3)')
    expect(await stored()).toBe('300')

    await button(p.viewer, T['night button']).click()
    await expect(p.viewer.getByText(T['night off'])).toBeVisible({ timeout: 10_000 })
    // When it turns off, the brightness goes back to what it was before night mode.
    expect(await filter()).toBe('brightness(1.2)')
    await expect(slider).toHaveValue('120')
    expect((await settings()).frameRate).toBe(15)
    // After reloading, what is stored is the last thing the user chose, not what night mode raised it to.
    await p.viewer.reload()
    await expect(button(p.viewer, T['viewer button'])).toBeVisible()
    expect(await stored()).toBe('300')
  })
})

test('night mode can also be changed from the camera, and each screen shows what is applied', async ({ browser }) => {
  await withHouse(browser, async (p) => {
    await expectVideo(p)
    await expect(p.viewer.getByText(T['viewer live'])).toBeVisible({ timeout: 15_000 })
    await expect(p.camera.getByText(T['night off'])).toBeVisible()
    await expect(p.viewer.getByText(T['night off'])).toBeVisible()

    // A tap first: if the camera has already dimmed, it only wakes it (and presses nothing); otherwise, it
    // restarts the DIM_AFTER_MS count. `force`: the tap lands wherever, on the layer or on the status.
    await p.camera.locator('.status').click({ force: true })
    await expect(p.camera.locator('.dim')).toBeHidden()
    await expect(p.camera.getByText(T['night off'])).toBeVisible()
    await button(p.camera, T['night button']).click()
    try {
      await expect(p.camera.getByText(T['night on'])).toBeVisible({ timeout: 10_000 })
    } catch {
      throw await p.failure('A doesn\'t show "Modo noche: activado" within 10 s after pressing its button.')
    }
    await expect(button(p.camera, T['night button'])).toHaveAttribute('aria-pressed', 'true')
    await expect(p.camera.getByText(T['night unsupported camera'])).toBeHidden()
    // It reaches the viewers with the beats.
    try {
      await expect(p.viewer.getByText(T['night on'])).toBeVisible({ timeout: 10_000 })
    } catch {
      throw await p.failure('B doesn\'t show "Modo noche: activado" within 10 s after A\'s button was pressed.')
    }

    // A viewer turns it off: the camera shows it too.
    await button(p.viewer, T['night button']).click()
    try {
      await expect(p.camera.getByText(T['night off'])).toBeVisible({ timeout: 10_000 })
    } catch {
      throw await p.failure('A doesn\'t show "Modo noche: desactivado" within 10 s after B turned it off.')
    }
    await expect(button(p.camera, T['night button'])).toHaveAttribute('aria-pressed', 'false')
    await expect(p.viewer.getByText(T['night off'])).toBeVisible({ timeout: 10_000 })
  })
})

// Closes camera A and checks the red layer, the alarm and silencing on B. `reducedMotion`: B asks for
// reduced motion (no animation at all, and everything works the same). `before`: what B does right before
// the camera closes (e.g. entering full screen); then, in addition, that ends.
async function closeCameraAlarm(p: Pages, reducedMotion: boolean, before?: () => Promise<void>) {
  await expectVideo(p)
  await expect(p.viewer.getByText(T['viewer live'])).toBeVisible({ timeout: 15_000 })
  expect(await oscillators(p.viewer)).toBe(0)
  if (reducedMotion) await p.viewer.emulateMedia({ reducedMotion: 'reduce' })
  await recordAlarmAnimations(p.viewer)
  await before?.()
  await p.camera.close()
  try {
    await expect(p.viewer.getByText(T['viewer no signal'], { exact: true })).toBeVisible({ timeout: 15_000 })
  } catch {
    throw await p.failure('B doesn\'t show "Sin señal" within 15 s after closing the camera.')
  }
  // The red layer fills the screen and can be used at once, with the animation still running.
  const alarm = p.viewer.locator('.alarm')
  await expect(alarm).toHaveClass(/alarm-full/)
  const reason = await alarm.locator('.alarm-reason').innerText()
  expect(reason.length).toBeGreaterThan(0)
  await expect(alarm.getByText(reason, { exact: true })).toBeVisible()
  await expect(button(p.viewer, T['alarm button'])).toBeVisible()
  // Focus goes to "Silenciar alarma".
  await expect(button(p.viewer, T['alarm button'])).toBeFocused()
  await expect(p.viewer.getByText(T['viewer live'])).toHaveCount(0)
  await expect(p.viewer.locator('#app')).toHaveClass(/no-signal/)
  expect(await oscillators(p.viewer)).toBe(1)
  if (before) {
    // Full screen ended, both the page's and the browser's.
    await expect(p.viewer.locator('#app')).not.toHaveClass(/full-view/)
    await expect(p.viewer.locator('.feed')).not.toHaveClass(/feed-full/)
    await expect.poll(() => p.viewer.evaluate(() => document.fullscreenElement)).toBeNull()
  }
  if (reducedMotion) {
    // Without motion: neither the opening nor the ripples.
    await p.viewer.waitForTimeout(500)
    expect(await alarmAnimations(p.viewer)).toEqual([])
    expect(await alarm.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
  } else {
    // The opening lasts at most 400 ms (the ripples, which repeat endlessly, don't count); it was seen starting.
    await expect.poll(async () => (await alarmAnimations(p.viewer)).filter((a) => Number.isFinite(a.end)).length).toBeGreaterThan(0)
    const reveal = (await alarmAnimations(p.viewer)).filter((a) => Number.isFinite(a.end))
    expect(reveal.filter((a) => a.end > 400)).toEqual([])
  }
  // Silencing stops the sound but keeps the warning: the layer shrinks into a strip over the video.
  await button(p.viewer, T['alarm button']).click()
  await expect(button(p.viewer, T['alarm button'])).toBeHidden()
  expect(await oscillators(p.viewer)).toBe(0)
  await expect(alarm).not.toHaveClass(/alarm-full/)
  await expect(alarm).toHaveClass(/alarm-banner/)
  await expect(p.viewer.getByText(T['viewer no signal'], { exact: true })).toBeVisible()
  await expect(alarm.getByText(reason, { exact: true })).toBeVisible()
  await expect(alarm.getByText(T['alarm silenced'], { exact: true })).toBeVisible()
  const feed = p.viewer.locator('.feed')
  await expect(feed).toBeVisible()
  const [box, banner] = [(await feed.boundingBox())!, (await alarm.boundingBox())!]
  expect(banner.y).toBeGreaterThanOrEqual(box.y - 1)
  expect(banner.y + banner.height).toBeLessThanOrEqual(box.y + box.height + 1)
  expect(banner.height).toBeLessThan(box.height)
  await expect(p.viewer.locator('#app')).toHaveClass(/no-signal/)
}

test('closing the camera raises the alert, also without motion', async ({ browser }) => {
  await withHouse(browser, (p) => closeCameraAlarm(p, true), countOscillatorsAndBlockable)
})

test('after silencing, another reason reopens the red layer and sounds again', async ({ browser }) => {
  await withHouse(
    browser,
    async (p) => {
      await expectVideo(p)
      await expect(p.viewer.getByText(T['viewer live'])).toBeVisible({ timeout: 15_000 })
      expect(await oscillators(p.viewer)).toBe(0)
      // First reason: this phone's sound stops (and play() is rejected: "Toca para ver" shows).
      // On a landscape phone, with the button inside the layer.
      await p.viewer.setViewportSize({ width: 844, height: 390 })
      await blockAudioPlay(p.viewer, true)
      await p.viewer.evaluate(() => document.querySelector('audio')!.pause())
      try {
        await expect(p.viewer.getByText(T['reason sound-stopped'])).toBeVisible({ timeout: 10_000 })
      } catch {
        throw await p.failure('B doesn\'t show the sound-stopped reason within 10 s.')
      }
      const alarm = p.viewer.locator('.alarm')
      await expect(alarm).toHaveClass(/alarm-full/)
      expect(await oscillators(p.viewer)).toBe(1)
      const tap = button(p.viewer, T['viewer start'])
      await expect(alarm.getByRole('button', { name: T['viewer start'], exact: true })).toBeVisible()
      // Not even on the red layer does the first-time notice show.
      await expect(p.viewer.getByText(T['viewer start notice'], { exact: true })).toHaveCount(0)
      // The layer scrolls from the top: scrolled all the way up, the icon isn't clipped; scrolled down, the button is reachable.
      expect(
        await alarm.evaluate((el) => {
          el.scrollTop = 0
          return el.firstElementChild!.getBoundingClientRect().top >= el.getBoundingClientRect().top
        }),
      ).toBe(true)
      await expect(p.viewer.getByText(T['viewer no signal'], { exact: true })).toBeInViewport({ ratio: 1 })
      await tap.scrollIntoViewIfNeeded()
      await expect(tap).toBeInViewport({ ratio: 1 })

      // Silenced: a strip over the video. On a narrow phone, the strip doesn't cover "Toca para ver".
      await button(p.viewer, T['alarm button']).click()
      expect(await oscillators(p.viewer)).toBe(0)
      await expect(alarm).toHaveClass(/alarm-banner/)
      await p.viewer.setViewportSize({ width: 320, height: 568 })
      await expect(tap).toBeVisible()
      await expect(p.viewer.getByText(T['viewer start notice'], { exact: true })).toHaveCount(0)
      const [bannerBox, tapBox] = [(await alarm.boundingBox())!, (await tap.boundingBox())!]
      const apart =
        tapBox.y >= bannerBox.y + bannerBox.height ||
        tapBox.y + tapBox.height <= bannerBox.y ||
        tapBox.x >= bannerBox.x + bannerBox.width ||
        tapBox.x + tapBox.width <= bannerBox.x
      expect(apart).toBe(true)
      expect(await noSideScrollOf(p.viewer)).toBe(true)
      expect(await clippedLabels(p.viewer)).toEqual([])

      // Second reason: the camera leaves. The layer comes back in full, with "Silenciar alarma", and sounds again.
      await p.camera.close()
      try {
        await expect(alarm.locator('.alarm-reason')).not.toHaveText(T['reason sound-stopped'], { timeout: 15_000 })
      } catch {
        throw await p.failure('B doesn\'t change reason within 15 s after closing the camera.')
      }
      await expect(alarm).toHaveClass(/alarm-full/)
      await expect(alarm).not.toHaveClass(/alarm-banner/)
      await expect(button(p.viewer, T['alarm button'])).toBeVisible()
      await expect(alarm.getByText(T['alarm silenced'], { exact: true })).toBeHidden()
      expect(await oscillators(p.viewer)).toBe(1)
    },
    countOscillatorsAndBlockable,
  )
})

test('closing the camera raises the alert', async ({ browser }) => {
  await withHouse(browser, (p) => closeCameraAlarm(p, false), countOscillatorsAndBlockable)
})

// ——— Full screen on the viewer ———

const fullButton = (page: Page) => button(page, T['viewer full screen'])
const leaveFullButton = (page: Page) => button(page, T['viewer exit full screen'])
// The page's full-screen mode: the class on #app.
const inFull = (page: Page) => page.evaluate(() => document.getElementById('app')!.classList.contains('full-view'))
// The browser's full-screen element (its id), or null.
const fullscreenId = (page: Page) => page.evaluate(() => document.fullscreenElement?.id ?? null)

// The video box: as big as fits (touching the screen on one side, within a pixel), inside the screen,
// centred, and with the incoming video's aspect ratio (letterboxed, not cropped).
const fullVideoBox = (page: Page) =>
  page.evaluate(() => {
    const video = document.querySelector('video')!
    const r = video.getBoundingClientRect()
    const [w, h] = [window.innerWidth, window.innerHeight]
    return {
      touches: Math.abs(r.width - w) <= 1 || Math.abs(r.height - h) <= 1,
      inside: r.left >= -1 && r.top >= -1 && r.right <= w + 1 && r.bottom <= h + 1,
      centred: Math.abs(r.left + r.width / 2 - w / 2) <= 1 && Math.abs(r.top + r.height / 2 - h / 2) <= 1,
      ratioOff: Math.abs(r.width / r.height / (video.videoWidth / video.videoHeight) - 1) < 0.02,
      fit: getComputedStyle(video).objectFit,
    }
  })
const filling = { touches: true, inside: true, centred: true, ratioOff: true, fit: 'contain' }

// From now on, every transition that starts in the controls over the picture.
const recordControlTransitions = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { controlTransitions: string[] }
    w.controlTransitions = []
    document.addEventListener('transitionstart', (e) => {
      if ((e.target as Element).closest('.feed-top')) w.controlTransitions.push(e.propertyName)
    })
  })
const controlTransitions = (page: Page) => page.evaluate(() => (window as unknown as { controlTransitions: string[] }).controlTransitions)

test('full screen: the button only shows with a picture and isn\'t shown while searching', async ({ page }) => {
  // A code with no camera: before the tap and while searching, there is no picture and no button.
  await page.goto(`/app/#house=${generateCode()}&mode=view`)
  await expect(button(page, T['viewer start'])).toBeVisible()
  await expect(fullButton(page)).toHaveCount(0)
  await button(page, T['viewer start']).click()
  await expect(page.getByText(T['viewer searching'])).toBeVisible()
  await page.waitForTimeout(1500)
  await expect(fullButton(page)).toHaveCount(0)
})

// As on an iPhone: no full screen for elements (only the page's).
const withoutElementFullscreen = (context: BrowserContext) =>
  context.addInitScript(() => {
    delete (Element.prototype as Partial<Element>).requestFullscreen
  })

test('full screen fills the screen without cropping, portrait and landscape, and the sound continues', async ({ browser }) => {
  await withHouse(
    browser,
    async (p) => {
      const v = p.viewer
      await v.setViewportSize({ width: 390, height: 844 })
      await expectVideo(p)
      await expect(v.getByText(T['viewer live'])).toBeVisible({ timeout: 15_000 })
      await expect(fullButton(v)).toBeVisible()
      // The button sits in the bottom right corner of the video card.
      const [card, corner] = [(await v.locator('.feed').boundingBox())!, (await fullButton(v).boundingBox())!]
      expect(corner.x + corner.width).toBeGreaterThan(card.x + card.width - 70)
      expect(corner.y + corner.height).toBeGreaterThan(card.y + card.height - 70)
      const audioPaused = () => v.evaluate(() => document.querySelector('audio')!.paused)
      const videoNode = await v.evaluateHandle(() => document.querySelector('video')!)

      await fullButton(v).click()
      expect(await inFull(v)).toBe(true)
      expect(await fullVideoBox(v)).toEqual(filling)
      // On top: status, network and exit; neither the tray nor "Volver" (leaving the viewer takes two steps).
      await expect(v.locator('.status')).toBeVisible()
      await expect(v.locator('.net')).toBeVisible()
      await expect(leaveFullButton(v)).toBeVisible()
      await expect(button(v, T['back'])).toBeHidden()
      await expect(fullButton(v)).toBeHidden()
      await expect(v.getByLabel(T['brightness'])).toBeHidden()
      await expect(button(v, T['night button'])).toBeHidden()
      await expect(v.getByRole('meter', { name: T['noise level'] })).toBeHidden()
      // The sound, as a glow at the bottom that follows --lvl.
      await expect(v.locator('.feed-glow')).toBeVisible()
      // The brightness is still applied to the picture, and it is the same <video>, playing.
      expect(await v.evaluate(() => getComputedStyle(document.querySelector('video')!).filter)).toMatch(/^brightness\(/)
      expect(await v.evaluate((node) => node === document.querySelector('video') && !node.paused, videoNode)).toBe(true)

      // Rotating the phone: it fills the screen just the same, without doing anything.
      await v.setViewportSize({ width: 844, height: 390 })
      expect(await fullVideoBox(v)).toEqual(filling)
      await expect(leaveFullButton(v)).toBeInViewport()
      await expect(v.locator('.status')).toBeInViewport()
      await v.setViewportSize({ width: 390, height: 844 })
      expect(await fullVideoBox(v)).toEqual(filling)

      // The sound didn't stop on entering or leaving, and it is still "En directo".
      expect(await audioPaused()).toBe(false)
      await leaveFullButton(v).click()
      expect(await inFull(v)).toBe(false)
      await expect(v.getByLabel(T['brightness'])).toBeVisible()
      await expect(button(v, T['back'])).toBeVisible()
      await expect(fullButton(v)).toBeVisible()
      await expect(v.locator('.feed-glow')).toBeHidden()
      expect(await audioPaused()).toBe(false)
      await v.waitForTimeout(2000)
      await expect(v.getByText(T['viewer live'])).toBeVisible()
      expect(await audioPaused()).toBe(false)
      expect(await v.evaluate((node) => node === document.querySelector('video') && !node.paused, videoNode)).toBe(true)
      // No browser full screen at any point.
      expect(await fullscreenId(v)).toBeNull()

      // Leaving the viewer from here leaves nothing of the full screen behind.
      await fullButton(v).click()
      expect(await inFull(v)).toBe(true)
      await leaveFullButton(v).click()
      await button(v, T['back']).click()
      await expect(button(v, T['camera button'])).toBeVisible()
      await expect(v.locator('#app')).not.toHaveClass(/full-view/)
    },
    withoutElementFullscreen,
  )
})

test('where the browser has full screen, it is used too, and leaving it another way ends the page\'s', async ({ browser }) => {
  await withHouse(browser, async (p) => {
    const v = p.viewer
    await expectVideo(p)
    await expect(v.getByText(T['viewer live'])).toBeVisible({ timeout: 15_000 })
    // For #app, which also carries the red layer.
    await fullButton(v).click()
    expect(await inFull(v)).toBe(true)
    await expect.poll(() => fullscreenId(v)).toBe('app')
    expect(await fullVideoBox(v)).toEqual(filling)
    await leaveFullButton(v).click()
    expect(await inFull(v)).toBe(false)
    await expect.poll(() => fullscreenId(v)).toBeNull()
    // Esc or a system gesture: the browser's goes away and the page's too.
    await fullButton(v).click()
    await expect.poll(() => fullscreenId(v)).toBe('app')
    await v.evaluate(() => document.exitFullscreen())
    await expect.poll(() => inFull(v)).toBe(false)
    await expect(fullButton(v)).toBeVisible()
    await expect(button(v, T['back'])).toBeVisible()
    await expect(v.getByLabel(T['brightness'])).toBeVisible()
    // If the browser's arrives after the page's has already been left, it is undone.
    await fullButton(v).click()
    await leaveFullButton(v).click()
    expect(await inFull(v)).toBe(false)
    await v.waitForTimeout(1000)
    expect(await fullscreenId(v)).toBeNull()
    await expect(v.getByText(T['viewer live'])).toBeVisible()
  })
})

test('in full screen the controls go away after 3 s; a tap brings them back without doing anything else', async ({ browser }) => {
  await withHouse(
    browser,
    async (p) => {
      const v = p.viewer
      await expectVideo(p)
      await expect(v.getByText(T['viewer live'])).toBeVisible({ timeout: 15_000 })
      await recordControlTransitions(v)
      await fullButton(v).click()
      await expect(leaveFullButton(v)).toBeVisible()
      await v.waitForTimeout(2000)
      await expect(leaveFullButton(v)).toBeVisible()
      await v.waitForTimeout(1600)
      await expect(leaveFullButton(v)).toBeHidden()
      await expect(v.locator('.status')).toBeHidden()
      await expect(v.locator('.net')).toBeHidden()
      // The sound glow doesn't go away.
      await expect(v.locator('.feed-glow')).toBeVisible()
      // They went with a fade.
      expect(await controlTransitions(v)).toContain('opacity')
      // A tap in the centre: they come back, and it stays in full screen.
      const { width, height } = v.viewportSize()!
      await v.mouse.click(width / 2, height / 2)
      await expect(leaveFullButton(v)).toBeVisible()
      await expect(v.locator('.status')).toBeVisible()
      expect(await inFull(v)).toBe(true)
      expect(await fullVideoBox(v)).toEqual(filling)
      // And they go away again after 3 s.
      await expect(leaveFullButton(v)).toBeHidden({ timeout: 4500 })
      // A tap right where "Salir" (hidden) is: it only shows them, it doesn't exit.
      // (Hidden, it isn't in the accessibility tree: it is found by its label.)
      const leave = (await v.locator(`button[aria-label="${T['viewer exit full screen']}"]`).boundingBox())!
      await v.mouse.click(leave.x + leave.width / 2, leave.y + leave.height / 2)
      await expect(leaveFullButton(v)).toBeVisible()
      expect(await inFull(v)).toBe(true)
      await leaveFullButton(v).click()
      expect(await inFull(v)).toBe(false)
    },
    withoutElementFullscreen,
  )
})

test('without motion, the full-screen controls go away without a fade', async ({ browser }) => {
  await withHouse(
    browser,
    async (p) => {
      const v = p.viewer
      await v.emulateMedia({ reducedMotion: 'reduce' })
      await expectVideo(p)
      await expect(v.getByText(T['viewer live'])).toBeVisible({ timeout: 15_000 })
      await recordControlTransitions(v)
      await fullButton(v).click()
      await expect(leaveFullButton(v)).toBeHidden({ timeout: 4500 })
      await v.mouse.click(20, v.viewportSize()!.height / 2)
      await expect(leaveFullButton(v)).toBeVisible()
      expect(await controlTransitions(v)).toEqual([])
      expect(await v.locator('.feed-top').evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0)
    },
    withoutElementFullscreen,
  )
})

test('if the camera closes in full screen, the red layer shows as usual and full screen ends', async ({ browser }) => {
  await withHouse(
    browser,
    (p) =>
      closeCameraAlarm(p, false, async () => {
        await fullButton(p.viewer).click()
        expect(await inFull(p.viewer)).toBe(true)
      }),
    countOscillatorsAndBlockable,
  )
})

const previewStreamId = (page: Page) =>
  page.evaluate(() => (document.querySelector('video')?.srcObject as MediaStream | null)?.id ?? null)

// Counts new frames in the page's <video>; false if 5 don't arrive within 10 s.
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

test('the camera shows the QR without stopping streaming, switches camera and dims', async ({ page }) => {
  await page.goto(`/app/#house=${generateCode()}`)
  await button(page, T['camera button']).click()
  const streaming = fill(T['camera status'], { n: 0 })
  await expectStreaming(page, 0)

  // With the QR open it doesn't dim, and streaming continues.
  await button(page, T['qr button']).click()
  const sheet = qrSheet(page)
  await expect(sheet.locator('canvas')).toBeVisible()
  await page.waitForTimeout(DIM_AFTER_MS + 1000)
  await expect(page.locator('.dim')).toBeHidden()
  await expectStreaming(page, 0)
  expect(await framesArrive(page)).toBe(true)
  // A tap outside the sheet closes it.
  await page.locator('.sheet-scrim').click({ position: { x: 20, y: 20 } })
  await expect(sheet).toBeHidden()

  const before = await previewStreamId(page)
  await button(page, T['switch camera button']).click()
  await expect.poll(() => previewStreamId(page)).not.toBe(before)
  await expectStreaming(page, 0)

  // Without touching, the black layer appears; a tap removes it.
  await expect(page.locator('.dim')).toBeVisible({ timeout: DIM_AFTER_MS + 5000 })
  // The status and, on its own line, the capture diagnostics.
  await expect(page.locator('.dim-text')).toHaveText(new RegExp(`^${streaming}\\s+Captura: t=`))
  // Once the one-second fade is over, nothing moves on the whole page.
  await page.waitForTimeout(1500)
  expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)).toBe(0)
  await page.locator('.dim').click()
  await expect(page.locator('.dim')).toBeHidden()
})

test('the camera shows the capture diagnostic line and, when healthy, doesn\'t restart', async ({ page }) => {
  await page.goto(`/app/#house=${generateCode()}`)
  await button(page, T['camera button']).click()
  await expectStreaming(page, 0)
  await page.waitForTimeout(8000)
  // In "Detalles técnicos".
  await openTech(page)
  const line = page.getByText(/^Captura: t=/)
  await expect(line).toBeVisible()
  await expect(line).toContainText('vigilante OK')
  await expect(line).toContainText('reinicios 0')
})

test('if the camera track ends, the capture restarts and viewers keep watching', async ({ browser }) => {
  await withHouse(browser, async (p) => {
    await expectVideo(p)
    const before = await previewStreamId(p.camera)
    await p.camera.evaluate(() => {
      const track = (document.querySelector('video')!.srcObject as MediaStream).getVideoTracks()[0]
      track.stop()
      track.dispatchEvent(new Event('ended'))
    })
    await expect.poll(() => previewStreamId(p.camera), { timeout: 15_000 }).not.toBe(before)
    await expectStreaming(p.camera, 1)
    // The diagnostics count the restart and its reason.
    await expect(p.camera.getByText(/^Captura: t=/)).toContainText('reinicios 1 (último: pista terminada)')
    await p.viewer.waitForTimeout(1000)
    if (!(await framesArrive(p.viewer))) throw await p.failure('B gets no new frames after the capture restarts.')

    // A viewer who arrives later gets the new stream.
    const lateContext = await browser.newContext()
    try {
      const late = await lateContext.newPage()
      await late.goto(`/app/#house=${p.code}`)
      await button(late, T['viewer button']).click()
      await button(late, T['viewer start']).click()
      if (!(await late.waitForFunction(() => (document.querySelector('video')?.videoWidth ?? 0) > 0, null, { timeout: 60_000 }).catch(() => null)))
        throw await p.failure('The late viewer gets no video.')
      if (!(await framesArrive(late))) throw await p.failure('The late viewer gets no frames.')
      await expectStreaming(p.camera, 2)
    } finally {
      await lateContext.close()
    }
  })
})

test('a tap on the dimmed screen doesn\'t press the button underneath', async ({ browser }) => {
  // With a touch screen, as on the iPhone: the click lands where the touch ends.
  const context = await browser.newContext({ hasTouch: true })
  try {
    const page = await context.newPage()
    await page.goto(`/app/#house=${generateCode()}`)
    await button(page, T['camera button']).click()
    await expectStreaming(page, 0)
    await expect(page.locator('.dim')).toBeVisible({ timeout: DIM_AFTER_MS + 5000 })

    const back = (await button(page, T['back']).boundingBox())!
    await page.touchscreen.tap(back.x + back.width / 2, back.y + back.height / 2)
    await expect(page.locator('.dim')).toBeHidden()
    await page.waitForTimeout(500)
    await expectStreaming(page, 0)
    await expect(button(page, T['back'])).toBeVisible()
  } finally {
    await context.close()
  }
})

test('with the camera\'s QR open, tapping outside closes it without pressing what is underneath', async ({ browser }) => {
  // With a touch screen, as on the iPhone: the click lands where the touch ends.
  const context = await browser.newContext({ hasTouch: true })
  try {
    const page = await context.newPage()
    await page.goto(`/app/#house=${generateCode()}`)
    await button(page, T['camera button']).click()
    await expectStreaming(page, 0)
    const night = button(page, T['night button'])
    await expect(night).toBeEnabled()
    await expect(night).toHaveAttribute('aria-pressed', 'false')
    const sheet = qrSheet(page)
    // Where "Modo noche", "Volver" and "Cambiar cámara" are: with the sheet open, under the dimmed backdrop.
    const center = async (name: string) => {
      const box = (await button(page, name).boundingBox())!
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }
    const scrimAt = (at: { x: number; y: number }) =>
      page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.classList.contains('sheet-scrim') ?? false, at)
    const stream = await previewStreamId(page)
    expect(stream).not.toBeNull()

    for (const name of [T['night button'], T['back'], T['switch camera button']]) {
      const at = await center(name)
      await button(page, T['qr button']).click()
      await expect(sheet).toBeVisible()
      expect(await scrimAt(at)).toBe(true)
      await page.touchscreen.tap(at.x, at.y)
      await expect(sheet).toBeHidden()
      await page.waitForTimeout(1000)
      // Night mode didn't change, the camera wasn't left, and the camera wasn't switched.
      await expect(night).toHaveAttribute('aria-pressed', 'false')
      await expect(page.getByText(T['night off'])).toBeVisible()
      await expectStreaming(page, 0)
      await expect(button(page, T['back'])).toBeVisible()
      expect(await previewStreamId(page)).toBe(stream)
    }
  } finally {
    await context.close()
  }
})

test('the camera\'s QR closes by itself after a minute and then the screen dims', async ({ page }) => {
  test.setTimeout(QR_CLOSE_MS + DIM_AFTER_MS + 60_000)
  await page.goto('/app/')
  await button(page, T['camera button']).click()
  // The first time it opens by itself.
  await expect(qrSheet(page)).toBeVisible()
  await expectStreaming(page, 0)
  await expect(qrSheet(page)).toBeHidden({ timeout: QR_CLOSE_MS + 5000 })
  // While open it didn't dim; once closed, it counts again.
  await expect(page.locator('.dim')).toBeHidden()
  await expect(page.locator('.dim')).toBeVisible({ timeout: DIM_AFTER_MS + 5000 })
  await expectStreaming(page, 0)
})

test('the camera isn\'t cropped and fits on a narrow and a landscape phone', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 2 })
  try {
    const page = await context.newPage()
    await page.goto(`/app/#house=${generateCode()}`)
    await button(page, T['camera button']).click()
    await expectStreaming(page, 0)
    // The preview has the camera video's aspect ratio (within 2 %).
    const mismatch = () =>
      page.evaluate(() => {
        const video = document.querySelector('video')!
        const box = video.getBoundingClientRect()
        return Math.abs(box.width / box.height / (video.videoWidth / video.videoHeight) - 1)
      })
    await expect.poll(mismatch).toBeLessThan(0.02)

    // Narrow phone: nothing scrolls sideways or gets clipped, not even with the details or the QR open.
    expect(await noSideScrollOf(page)).toBe(true)
    expect(await clippedLabels(page)).toEqual([])
    await openTech(page)
    expect(await noSideScrollOf(page)).toBe(true)
    expect(await clippedLabels(page)).toEqual([])
    // What doesn't fit scrolls inside #app; the document never scrolls.
    const scrolls = () =>
      page.evaluate(() => {
        const app = document.getElementById('app')!
        app.scrollTop = app.scrollHeight
        return { document: document.documentElement.scrollHeight > window.innerHeight, app: app.scrollTop > 0 }
      })
    expect(await scrolls()).toEqual({ document: false, app: true })
    await button(page, T['qr button']).click()
    await expect(qrSheet(page)).toBeVisible()
    expect(await noSideScrollOf(page)).toBe(true)
    expect(await clippedLabels(page)).toEqual([])
    // With #app scrolled, the sheet layer covers the whole screen.
    const layerBox = await page.locator('.sheet-layer:not([hidden])').evaluate((el) => {
      const r = el.getBoundingClientRect()
      return [r.x, r.y, r.width, r.height]
    })
    expect(layerBox).toEqual([0, 0, 320, 568])
    await qrSheet(page).getByRole('button', { name: T['close'], exact: true }).click()
    await expect(qrSheet(page)).toBeHidden()

    // Landscape phone: the preview shows, with no sideways scroll, and the actions are reachable.
    await page.setViewportSize({ width: 844, height: 390 })
    await expect(page.locator('video')).toBeInViewport()
    expect(await noSideScrollOf(page)).toBe(true)
    expect(await clippedLabels(page)).toEqual([])
    expect(await mismatch()).toBeLessThan(0.02)
    for (const name of [T['switch camera button'], T['night button'], T['qr button']]) {
      await button(page, name).scrollIntoViewIfNeeded()
      await expect(button(page, name)).toBeInViewport()
    }
  } finally {
    await context.close()
  }
})
