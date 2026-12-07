import { test, expect, type Page } from '@playwright/test'
import { generateCode } from '../src/house'
import { LANDING_TEXTS } from '../src/landing/page'
import { en as appEn } from '../src/texts/en'
// As in smoke.spec.ts: the browser runs in Spanish (playwright.config.ts) and the expected texts come from
// the Spanish dictionary, not from `T` (which in Node follows the machine's language).
import { es as T } from '../src/texts/es'

// The landing page (the root and /en/) and how it relates to the web version (/app/). None of this
// needs relays: there is no pairing.

const L = LANDING_TEXTS.es
const E = LANDING_TEXTS.en
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const link = (page: Page, name: string) => page.getByRole('link', { name, exact: true })
const path = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

test('the root is the Spanish landing page, and "Usar la versión web" opens the app', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'es')
  await expect(page).toHaveTitle(L['meta title'])
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(L['hero title'])
  // The test browser prefers Spanish: the other language isn't offered at the top.
  await expect(page.getByText(L['other language notice'])).toBeHidden()
  // The iPhone app isn't published yet: the page says so, and offers no download.
  await expect(page.getByRole('article', { name: L['app name'] })).toContainText(L['app tag'])
  await expect(link(page, L['app download'])).toHaveCount(0)
  // It stores nothing.
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([])

  await link(page, L['hero use']).first().click()
  await expect(button(page, T['camera button'])).toBeVisible()
  expect(path(page)).toBe('/app/')
  expect(errors).toEqual([])
})

test('the header anchors lead to their section', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('navigation', { name: L['nav name'] }).getByRole('link', { name: L['nav versions'], exact: true }).click()
  await expect(page.getByRole('heading', { name: L['versions title'], exact: true })).toBeInViewport()
  await page.getByRole('navigation', { name: L['nav name'] }).getByRole('link', { name: L['nav privacy'], exact: true }).click()
  await expect(page.getByRole('heading', { name: L['privacy title'], exact: true })).toBeInViewport()
})

test('an old pairing link (#casa=…&modo=ver), at the root, opens the web version viewer', async ({ page }) => {
  await page.goto(`/#casa=${generateCode()}&modo=ver`)
  await expect(button(page, T['viewer start'])).toBeVisible()
  // In the web version, and with the code out of sight.
  expect(path(page)).toBe('/app/')
  expect(page.url()).not.toContain('casa=')
})

test('a current pairing link (#house=…&mode=view), at the root, opens the web version viewer', async ({ page }) => {
  await page.goto(`/#house=${generateCode()}&mode=view`)
  await expect(button(page, T['viewer start'])).toBeVisible()
  expect(path(page)).toBe('/app/')
  expect(page.url()).not.toContain('house=')
})

test('a paired device opening the root goes to the web version; "Acerca de" takes it back to the landing page', async ({ page }) => {
  await page.goto(`/app/#house=${generateCode()}`)
  await expect(button(page, T['unpair button'])).toBeVisible()
  await page.goto('about:blank')
  await page.goto('/')
  await expect(button(page, T['unpair button'])).toBeVisible()
  expect(path(page)).toBe('/app/')

  await link(page, T['about link']).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(L['hero title'])
  expect(path(page)).toBe('/?info')
  // And back in the web version, it is still paired.
  await page.getByRole('banner').getByRole('link', { name: L['nav open'], exact: true }).click()
  await expect(button(page, T['unpair button'])).toBeVisible()
})

test('unpaired, "Acerca de" is there too, in the same row as "Privacidad"', async ({ page }) => {
  await page.goto('/app/')
  await expect(link(page, T['about link'])).toBeVisible()
  await expect(page.locator('.foot-row').last().locator('button, a')).toHaveText([T['help link'], T['privacy link'], T['about link']])
  await link(page, T['about link']).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(L['hero title'])
})

test('with the browser in English: the root offers the English page, and the web version links to it', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'en-US' })
  try {
    const page = await context.newPage()
    await page.goto('/')
    // It stays in Spanish (no redirect by language), with the notice at the top.
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(L['hero title'])
    await expect(page.getByText(L['other language notice'])).toBeVisible()
    await link(page, L['other language go']).click()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await expect(page).toHaveTitle(E['meta title'])
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(E['hero title'])
    await expect(page.getByText(E['other language notice'])).toBeHidden()
    expect(path(page)).toBe('/en/')

    await link(page, E['hero use']).first().click()
    await expect(button(page, appEn['camera button'])).toBeVisible()
    expect(path(page)).toBe('/app/')
    await link(page, appEn['about link']).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(E['hero title'])
    expect(path(page)).toBe('/en/')

    // "Español" (in the header, outside the sections' navigation) leads to the root and stays there.
    await page.getByRole('banner').getByRole('link', { name: E['other language'], exact: true }).click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(L['hero title'])
    expect(path(page)).toBe('/?info')
  } finally {
    await context.close()
  }
})

test('animations only run in view, and the pairing one starts over when it comes into view', async ({ page }) => {
  await page.goto('/')
  const flow = page.locator('.flow')
  const running = () => flow.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length)
  // At the very top, the pairing animation is out of view: stopped.
  await expect(flow).toHaveClass(/\boff\b/)
  expect(await running()).toBe(0)
  await flow.scrollIntoViewIfNeeded()
  await expect(flow).not.toHaveClass(/\boff\b/)
  expect(await running()).toBeGreaterThan(10)
  // It has just come into view: it is at the first beat (step 1 lit), not where it left off.
  const time = await flow.locator('.step-1').evaluate((el) => Number(el.getAnimations()[0].currentTime))
  expect(time).toBeLessThan(3000)
  // The scene fits in its box, and is announced as an image with its description.
  await expect(page.getByRole('img', { name: L['flow image'] })).toBeVisible()
  // The Android card: future development.
  await expect(page.getByRole('article', { name: L['android name'] })).toContainText(L['android tag'])
})

test('with reduced motion, nothing animates and the scene shows both devices live', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  try {
    const page = await context.newPage()
    await page.goto('/')
    await page.locator('.flow').scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
    const opacity = (selector: string) => page.locator(selector).evaluate((el) => getComputedStyle(el).opacity)
    expect(await opacity('.a-live')).toBe('1')
    expect(await opacity('.b-live')).toBe('1')
    for (const hidden of ['.a-home', '.b-idle', '.b-scan', '.b-search', '.packet-1']) expect(await opacity(hidden)).toBe('0')
  } finally {
    await context.close()
  }
})

test('on a narrow phone (320×568) the landing page doesn\'t scroll sideways, in either language', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, deviceScaleFactor: 2 })
  try {
    const page = await context.newPage()
    for (const [url, texts] of [['/', L], ['/en/', E]] as const) {
      await page.goto(url)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(texts['hero title'])
      expect(await noSideScroll(page)).toBe(true)
      // The header's first row: the brand, the other language and the button that opens the web version,
      // all in view and on the same line.
      const banner = page.getByRole('banner')
      const open = banner.getByRole('link', { name: texts['nav open'], exact: true })
      const other = banner.getByRole('link', { name: texts['other language'], exact: true })
      await expect(open).toBeInViewport({ ratio: 1 })
      await expect(other).toBeInViewport({ ratio: 1 })
      const middle = async (l: typeof open) => {
        const box = (await l.boundingBox())!
        return box.y + box.height / 2
      }
      expect(Math.abs((await middle(open)) - (await middle(other)))).toBeLessThan(2)
      // Below it, the sections: a row that scrolls sideways (not the page).
      await expect(banner.getByRole('navigation', { name: texts['nav name'] })).toBeVisible()
      // A question opens and shows its answer.
      await page.getByText(texts['question away'], { exact: true }).click()
      await expect(page.getByText(texts['answer away'], { exact: true })).toBeVisible()
      expect(await noSideScroll(page)).toBe(true)
    }
  } finally {
    await context.close()
  }
})

test('on a phone, the sections are a row under the header and lead to their section', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  try {
    const page = await context.newPage()
    await page.goto('/')
    const nav = page.getByRole('navigation', { name: L['nav name'] })
    for (const name of [L['nav how'], L['nav privacy']]) await expect(nav.getByRole('link', { name, exact: true })).toBeInViewport()
    await nav.getByRole('link', { name: L['nav privacy'], exact: true }).click()
    // The section title is in view, not hidden under the two-row header.
    const heading = page.getByRole('heading', { name: L['privacy title'], exact: true })
    await expect(heading).toBeInViewport()
    const header = (await page.getByRole('banner').boundingBox())!
    await expect.poll(async () => (await heading.boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height)
    expect(await noSideScroll(page)).toBe(true)
  } finally {
    await context.close()
  }
})

test('the first Tab reaches "Saltar al contenido", which shows and takes the keyboard to the content', async ({ page }) => {
  await page.goto('/')
  const skip = link(page, L['skip link'])
  await expect(skip).not.toBeInViewport()
  await page.keyboard.press('Tab')
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  // The next Tab goes into the content, past the header.
  await page.keyboard.press('Tab')
  expect(await page.evaluate(() => !!document.activeElement?.closest('main'))).toBe(true)
})

test('"Pausar animaciones" stops every animation, also in view, and is remembered', async ({ page }) => {
  await page.goto('/')
  const flow = page.locator('.flow')
  const running = () => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)
  await flow.scrollIntoViewIfNeeded()
  await expect(flow).not.toHaveClass(/\boff\b/)
  const toggle = page.getByRole('button', { name: L['pause animations'], exact: true }).first()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(running).toBe(0)
  await expect(page.locator('.anim:not(.off)')).toHaveCount(0)
  // Scrolling to the features doesn't start them.
  await page.locator('.feature-demo').first().scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)
  expect(await running()).toBe(0)
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['bm.motion'])

  // After a reload, still paused; pressing it again starts them and forgets the choice.
  await page.reload()
  await flow.scrollIntoViewIfNeeded()
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await page.waitForTimeout(300)
  expect(await running()).toBe(0)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(running).toBeGreaterThan(10)
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([])
})

test('with reduced motion there is nothing to pause: the button isn\'t shown', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  try {
    const page = await context.newPage()
    await page.goto('/')
    await expect(page.getByRole('button', { name: L['pause animations'], exact: true })).toHaveCount(0)
  } finally {
    await context.close()
  }
})

test('the head preloads the headline font, the same fingerprinted file the stylesheet uses; the web version isn\'t indexed', async ({ page }) => {
  const fonts: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('.woff2')) fonts.push(new URL(r.url()).pathname)
  })
  await page.goto('/')
  const href = await page.locator('link[rel="preload"][as="font"]').getAttribute('href')
  expect(href).toMatch(/^\.\/assets\/fraunces-latin-wght-normal-[\w-]+\.woff2$/)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  // Requested once: the preload and the @font-face are the same file.
  expect(fonts.filter((f) => f.includes('fraunces-latin-wght-normal'))).toEqual([`/${href!.slice(2)}`])

  await page.goto('/app/')
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex')
  const sitemap = await page.request.get('/sitemap.xml')
  expect(sitemap.ok()).toBe(true)
})
