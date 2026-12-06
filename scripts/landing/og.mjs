// Dibuja las imágenes que acompañan a un enlace compartido (og:image): public/og-es.png y public/og-en.png,
// 1200×630. Usa la propia página de presentación (su hoja de estilos, su ilustración y sus textos), así
// que hay que repetirlo si cambian el título de la portada o la ilustración:
//
//   npm run og
import { createServer } from 'vite'
import { chromium } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { LANDING_TEXTS } from '../../src/landing/page.ts'
import { PAGE_PATH } from '../../src/landing/site.ts'
import { DICTIONARIES } from '../../src/texts.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))
const server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: false } })
await server.listen()
const base = server.resolvedUrls.local[0]
const browser = await chromium.launch()

// La tarjeta: a la izquierda, la marca, el título de la portada y el antetítulo; a la derecha, la ilustración.
const CARD_CSS = `
  body { width: 1200px; height: 630px; overflow: hidden; }
  .card { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 24px; height: 100%; padding: 0 72px; }
  .card .logo { margin: 0 0 40px; font-size: 30px; gap: 16px; }
  .card .logo .mark { --mark: 44px; }
  .card h1 { font-size: 76px; line-height: 1.04; letter-spacing: -0.02em; }
  .card .eyebrow { margin: 36px 0 0; font-size: 22px; }
  .card .hero-art { font-size: 17px; }
`

try {
  for (const lang of ['es', 'en']) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
    await page.goto(base + PAGE_PATH[lang])
    await page.evaluate(
      ([css, name, title, eyebrow]) => {
        const art = document.querySelector('.hero-art')
        const text = document.createElement('div')
        const line = (tag, className, content) => Object.assign(document.createElement(tag), { className, textContent: content })
        const logo = line('p', 'logo', name)
        logo.prepend(line('span', 'mark', ''))
        text.append(logo, line('h1', '', title), line('p', 'eyebrow', eyebrow))
        const card = line('div', 'card', '')
        card.append(text, art)
        document.body.replaceChildren(card, Object.assign(document.createElement('style'), { textContent: css }))
      },
      [CARD_CSS, DICTIONARIES[lang]['título'], LANDING_TEXTS[lang]['portada título'], LANDING_TEXTS[lang]['portada antetítulo']],
    )
    await page.evaluate(() => document.fonts.ready)
    const path = fileURLToPath(new URL(`../../public/og-${lang}.png`, import.meta.url))
    await page.screenshot({ path })
    console.log(path)
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
