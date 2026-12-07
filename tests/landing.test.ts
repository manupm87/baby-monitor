import { test, expect } from 'vitest'
import { generateCode, LEGACY_STORAGE_KEY, STORAGE_KEY } from '../src/house'
import {
  HEADLINE_FONT,
  LANDING_TEXTS,
  LANGUAGE_HINT_SCRIPT,
  MOTION_KEY,
  MOTION_SCRIPT,
  REDIRECT_SCRIPT,
  landingLanguage,
  renderLanding,
} from '../src/landing/page'
import { APP_PATH, PAGE_PATH, REPO_URL, SITE_URL, STAY_QUERY, landingFromApp } from '../src/landing/site'
import { en } from '../src/landing/texts/en'
import { es } from '../src/landing/texts/es'
import { DICTIONARIES } from '../src/texts'
import sitemap from '../public/sitemap.xml?raw'

const page = (lang: 'es' | 'en', storeUrl: string | null = null) => {
  const { head, body } = renderLanding(lang, { storeUrl })
  return { head, body, all: head + body }
}
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])

test('the landing page has the same keys in Spanish and English, and none empty', () => {
  expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort())
  expect(LANDING_TEXTS).toEqual({ es, en })
  for (const dict of [es, en]) for (const text of Object.values(dict)) expect(text.trim()).not.toBe('')
  // Only what isn't translated is the same.
  const same = (Object.keys(es) as (keyof typeof es)[]).filter((k) => es[k] === en[k])
  expect(same).toEqual(['footer rights'])
})

test('the English follows the glossary: "device" not "phone" (except iPhone), no exclamation marks, "Wi-Fi" spelt like that', () => {
  // The other-language notice is in that language: on the English page, in Spanish.
  const { 'other language': _name, 'other language notice': _hint, 'other language go': _go, ...english } = en
  for (const text of Object.values(english)) {
    expect(text).not.toMatch(/\bphones?\b/i) // "iPhone" and "microphone" are fine
    expect(text).not.toContain('!')
    expect(text).not.toMatch(/\bwifi\b|WiFi|Wi-fi|wi-fi|Wifi/)
    expect(text).not.toMatch(/["']/) // typographic quotes
  }
})

test('the Spanish follows its style guide: «aplicación» never abbreviated, quotes «…», no exclamation marks', () => {
  const { 'other language': _name, 'other language notice': _hint, 'other language go': _go, ...spanish } = es
  for (const text of Object.values(spanish)) {
    expect(text.replace('App Store', '')).not.toMatch(/\bapps?\b/i) // "App Store" is a proper name
    expect(text).not.toMatch(/["'“”¡!]/)
    expect(text).not.toMatch(/\b(móvil|teléfono)/i)
  }
})

test('each language is generated with its text, and every text in its dictionary appears on the page', () => {
  // These only appear once the app is published. ('app tag available' too, but its word is inside the
  // web version's tag: the App Store listing test checks it.)
  const onlyWhenAvailable = ['app download', 'answer date available']
  const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  for (const lang of ['es', 'en'] as const) {
    const { all } = page(lang)
    for (const [key, text] of Object.entries(LANDING_TEXTS[lang])) {
      if (key === 'app tag available') continue
      expect([key, all.includes(escaped(text))]).toEqual([key, !onlyWhenAvailable.includes(key)])
    }
    // The name, the aid notice and the illustration's labels are the app's.
    for (const key of ['title', 'aid notice', 'viewer live', 'network local', 'camera streaming'] as const)
      expect(all).toContain(DICTIONARIES[lang][key])
  }
})

test('each page head carries its canonical address, both language alternates and the image', () => {
  const spanish = page('es').head
  const english = page('en').head
  expect(spanish).toContain(`<link rel="canonical" href="${SITE_URL}" />`)
  expect(english).toContain(`<link rel="canonical" href="${SITE_URL}en/" />`)
  for (const head of [spanish, english]) {
    expect(head).toContain(`<link rel="alternate" hreflang="es" href="${SITE_URL}" />`)
    expect(head).toContain(`<link rel="alternate" hreflang="en" href="${SITE_URL}en/" />`)
    expect(head).toContain(`<link rel="alternate" hreflang="x-default" href="${SITE_URL}en/" />`)
  }
  expect(spanish).toContain(`<meta property="og:image" content="${SITE_URL}og-es.png" />`)
  expect(english).toContain(`<meta property="og:image" content="${SITE_URL}og-en.png" />`)
  // The structured data is valid JSON and points to the web version: a web app, for any system.
  const json = /<script type="application\/ld\+json">(.*?)<\/script>/.exec(spanish)![1]
  expect(JSON.parse(json)).toMatchObject({
    '@type': 'WebApplication',
    url: `${SITE_URL}${APP_PATH}`,
    operatingSystem: 'Any (Safari 16.4+ on iPhone)',
    offers: { price: '0' },
    publisher: { '@type': 'Organization', url: SITE_URL },
  })
})

test('each page head carries the share card for every network: the image with its description, title and text', () => {
  for (const lang of ['es', 'en'] as const) {
    const L = LANDING_TEXTS[lang]
    const { head } = page(lang)
    const image = `${SITE_URL}og-${lang}.png`
    expect(head).toContain(`<meta property="og:image:alt" content="${L['og image alt']}" />`)
    expect(head).toContain('<meta name="twitter:card" content="summary_large_image" />')
    expect(head).toContain(`<meta name="twitter:title" content="${L['meta title']}" />`)
    expect(head).toContain(`<meta name="twitter:description" content="${L['meta description']}" />`)
    expect(head).toContain(`<meta name="twitter:image" content="${image}" />`)
    expect(head).toContain(`<meta name="twitter:image:alt" content="${L['og image alt']}" />`)
    // The headline font, preloaded (Vite turns the path into the fingerprinted file).
    expect(head).toContain(`<link rel="preload" as="font" type="font/woff2" href="${HEADLINE_FONT}" crossorigin />`)
  }
})

test('the sitemap lists the landing page in both languages, at the deployed address, and not the web version', () => {
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
  expect(locs).toEqual([SITE_URL + PAGE_PATH.es, SITE_URL + PAGE_PATH.en])
  expect(sitemap).not.toContain(SITE_URL + APP_PATH)
})

test('the page doesn\'t promise what isn\'t so: "never recorded", or working without the internet', () => {
  for (const text of Object.values(en)) expect(text).not.toMatch(/never recorded|no recordings|even if the internet goes down/i)
  for (const text of Object.values(es)) expect(text).not.toMatch(/no se graban|no hay grabaciones|aunque internet se caiga/i)
  for (const lang of ['es', 'en'] as const) {
    const L = LANDING_TEXTS[lang]
    const { body } = page(lang)
    // The lock warning, visible on the web version card and under the alarm.
    const web = /<article class="version version-accent"[^>]*>(.*?)<\/article>/s.exec(body)![1]
    expect(web).toContain(`<p class="version-note version-warn">${L['lock warning']}</p>`)
    expect(body).toMatch(new RegExp(`${L['feature alarm text']}</p><p class="feature-note">${L['lock warning']}</p>`))
  }
})

test('the header: a skip link first, the sections in their navigation, and the other language outside it', () => {
  for (const lang of ['es', 'en'] as const) {
    const L = LANDING_TEXTS[lang]
    const { body } = page(lang)
    expect(body.trimStart().startsWith(`<a class="skip-link" href="#top">${L['skip link']}</a>`)).toBe(true)
    expect(body).toContain('<main id="top" tabindex="-1">')
    const nav = /<nav class="nav"[^>]*>(.*?)<\/nav>/s.exec(body)![1]
    expect(nav).not.toContain(L['other language'])
    const header = /<header class="top">(.*?)<\/header>/s.exec(body)![1]
    expect(header).toMatch(new RegExp(`<a class="lang-link" href="[^"]+" lang="\\w+" hreflang="\\w+">${L['other language']}</a>`))
  }
})

test('links between pages are relative: the web version, the other language and the page\'s own anchors', () => {
  const spanish = page('es').body
  const english = page('en').body
  expect(hrefs(spanish).filter((h) => h === APP_PATH)).toHaveLength(4) // header, hero, card and closing
  expect(hrefs(english).filter((h) => h === `../${APP_PATH}`)).toHaveLength(4)
  expect(hrefs(spanish)).toContain('en/')
  // From the English page to the Spanish one, with STAY_QUERY: a paired device must not jump to the web version.
  expect(hrefs(english)).toContain(`../${STAY_QUERY}`)
  for (const body of [spanish, english]) {
    for (const href of hrefs(body)) {
      // Nothing absolute within the site (it is served from a subfolder).
      expect(href.startsWith('/')).toBe(false)
      if (href.startsWith('#')) expect(body).toMatch(new RegExp(`id="${href.slice(1)}"`))
    }
  }
})

test('from the web version, "About" leads to the landing page in its language', () => {
  expect(landingFromApp('es')).toBe(`../${STAY_QUERY}`)
  expect(landingFromApp('en')).toBe('../en/')
})

test('without an App Store listing: "In development", the repository and no download', () => {
  const { all } = page('es')
  expect(all).toContain(es['app tag'])
  expect(all).toContain(es['app note'])
  expect(all).toContain(es['answer date'])
  expect(all).toContain(es['app follow'])
  expect(all).not.toContain(es['app download'])
  expect(all).not.toContain('apps.apple.com')
  // The only thing outside the site is the repository.
  expect(hrefs(page('es').body).filter((h) => /^https?:/.test(h)).every((h) => h.startsWith(REPO_URL))).toBe(true)
})

test('the Android app shows as future development: no date, no link, also with the iPhone one already published', () => {
  for (const lang of ['es', 'en'] as const) {
    const L = LANDING_TEXTS[lang]
    for (const store of [null, 'https://apps.apple.com/app/id0000000000']) {
      const { body } = page(lang, store)
      const card = /<article class="version version-later"[^>]*>(.*?)<\/article>/s.exec(body)![1]
      expect(card).toContain(`<p class="tag tag-later">${L['android tag']}</p>`)
      expect(card).toContain(L['android name'])
      expect(card).toContain(L['android note'])
      expect(hrefs(card)).toEqual([])
      expect(body).toContain(L['answer android'])
    }
  }
})

test('the pairing animation carries its description, and each feature its demo, which is decoration', () => {
  for (const lang of ['es', 'en'] as const) {
    const { body } = page(lang)
    expect(body).toContain(`<div class="stage" role="img" aria-label="${LANDING_TEXTS[lang]['flow image']}">`)
    // The three steps are inside the animation (they light up with it), numbered.
    expect(body.match(/<li class="step step-[123]">/g)).toHaveLength(3)
    expect(body.match(/<div class="demo demo-\w+" aria-hidden="true">/g)).toHaveLength(6)
    // The gradients of each room drawing aren't repeated.
    const ids = [...body.matchAll(/ id="([^"]+)"/g)].map((m) => m[1])
    expect(new Set(ids).size).toBe(ids.length)
  }
})

test('with an App Store listing: the download button, "Available", and no notice that it isn\'t available', () => {
  const store = 'https://apps.apple.com/app/id0000000000'
  for (const lang of ['es', 'en'] as const) {
    const L = LANDING_TEXTS[lang]
    const { body } = page(lang, store)
    expect(hrefs(body).filter((h) => h === store)).toHaveLength(2) // hero and card
    expect(body).toContain(L['app download'])
    expect(body).toContain(L['app tag available'])
    expect(body).toContain(L['answer date available'])
    expect(body).toContain(`<p class="tag tag-ok">${L['app tag available']}</p>`)
    expect(body).not.toContain(L['app tag'])
    expect(body).not.toContain(L['app note'])
    expect(body).not.toContain(L['answer date'])
    // It still says they don't pair with each other.
    expect(body).toContain(L['app separate'])
  }
})

test('which path is a landing page', () => {
  expect(landingLanguage('/index.html')).toBe('es')
  expect(landingLanguage('/en/index.html')).toBe('en')
  expect(landingLanguage('index.html')).toBe('es')
  expect(landingLanguage('/app/index.html')).toBeNull()
  expect(landingLanguage('/scripts/relays/index.html')).toBeNull()
})

// The root script, run with a fake location and storage: where it sends you. `stored` is the code under
// the current key; `legacy`, the one under the key of earlier versions (bm.casa).
function redirect(hash: string, search: string, stored: string | null | Error, legacy: string | null = null): string | null {
  let target: string | null = null
  const location = { hash, search, replace: (to: string) => void (target = to) }
  const localStorage = {
    getItem(key: string) {
      if (stored instanceof Error) throw stored
      return key === STORAGE_KEY ? stored : key === LEGACY_STORAGE_KEY ? legacy : null
    },
  }
  new Function('location', 'localStorage', REDIRECT_SCRIPT)(location, localStorage)
  return target
}

test('only the root (Spanish) page carries the redirect script', () => {
  expect(page('es').head).toContain(`<script>${REDIRECT_SCRIPT}</script>`)
  expect(page('en').head).not.toContain('location.replace')
})

test('a pairing link at the root goes to the web version with its fragment intact', () => {
  const code = generateCode()
  expect(redirect(`#house=${code}&mode=view`, '', null)).toBe(`${APP_PATH}#house=${code}&mode=view`)
  expect(redirect(`#mode=view&house=${code}`, '', null)).toBe(`${APP_PATH}#mode=view&house=${code}`)
})

test('an old pairing link (#casa=… at the root) goes to the web version with its fragment intact', () => {
  const code = generateCode()
  expect(redirect(`#casa=${code}&modo=ver`, '', null)).toBe(`${APP_PATH}#casa=${code}&modo=ver`)
  expect(redirect(`#casa=${code}`, '', null)).toBe(`${APP_PATH}#casa=${code}`)
  expect(redirect(`#modo=ver&casa=${code}`, '', null)).toBe(`${APP_PATH}#modo=ver&casa=${code}`)
  // Also if it arrives with something after "?" or without being able to read storage.
  expect(redirect(`#casa=${code}&modo=ver`, STAY_QUERY, null)).toBe(`${APP_PATH}#casa=${code}&modo=ver`)
  expect(redirect(`#casa=${code}`, '', new Error('blocked'))).toBe(`${APP_PATH}#casa=${code}`)
})

test('a paired device opening the root goes to the web version; with "?info", it stays', () => {
  const code = generateCode()
  expect(redirect('', '', code)).toBe(APP_PATH)
  expect(redirect('#como-funciona', '', code)).toBe(APP_PATH)
  expect(redirect('', STAY_QUERY, code)).toBeNull()
  expect(redirect('#versiones', STAY_QUERY, code)).toBeNull()
})

test('a device paired by an earlier version (code under bm.casa) also goes to the web version', () => {
  const code = generateCode()
  expect(redirect('', '', null, code)).toBe(APP_PATH)
  expect(redirect('', STAY_QUERY, null, code)).toBeNull()
  expect(redirect('', '', null, 'not-a-code')).toBeNull()
})

test('unpaired, with an invalid code or without storage, the root stays on the landing page', () => {
  expect(redirect('', '', null)).toBeNull()
  expect(redirect('#versiones', '', null)).toBeNull()
  expect(redirect('', '', 'not-a-code')).toBeNull()
  expect(redirect('', '', generateCode() + 'a')).toBeNull()
  expect(redirect('', '', new Error('blocked'))).toBeNull()
  // A fragment with an invalid code doesn't count: letters the alphabet doesn't have, or another length.
  expect(redirect('#casa=iiiiiiiiiiiiiiiiiiii', '', null)).toBeNull()
  expect(redirect('#house=iiiiiiiiiiiiiiiiiiii', '', null)).toBeNull()
  expect(redirect(`#casa=${generateCode().slice(1)}`, '', null)).toBeNull()
  expect(redirect(`#micasa=${generateCode()}`, '', null)).toBeNull()
  expect(redirect(`#myhouse=${generateCode()}`, '', null)).toBeNull()
})

// The other-language notice: shown only if the browser prefers the other one.
function hintShown(pageLang: 'es' | 'en', languages: string[] | undefined, language?: string): boolean {
  const hint = { hidden: true }
  const navigator = { languages, language }
  const document = { documentElement: { lang: pageLang }, getElementById: () => hint }
  new Function('navigator', 'document', LANGUAGE_HINT_SCRIPT)(navigator, document)
  return !hint.hidden
}

test('the other-language notice shows only when the browser prefers the other one (the rule in src/texts.ts)', () => {
  expect(hintShown('es', ['es-ES', 'en'])).toBe(false)
  expect(hintShown('es', ['en-GB', 'es'])).toBe(true)
  expect(hintShown('es', ['fr', 'de'])).toBe(true) // neither Spanish nor English: English
  expect(hintShown('es', ['ca', 'es'])).toBe(false)
  expect(hintShown('en', ['en-US'])).toBe(false)
  expect(hintShown('en', ['es-419', 'en'])).toBe(true)
  expect(hintShown('en', ['fr'])).toBe(false)
  // Without `languages`, `language` counts.
  expect(hintShown('es', undefined, 'en-US')).toBe(true)
  expect(hintShown('es', [], 'es-MX')).toBe(false)
})

// The animations script, run with a fake page: `.anim` elements, the "Pause animations" buttons, storage
// and an IntersectionObserver that the test drives.
function motionPage({ stored = null as string | null | Error, observer = true } = {}) {
  const el = (restart = false) => {
    const classes = new Set<string>()
    return {
      classList: {
        add: (c: string) => void classes.add(c),
        remove: (c: string) => void classes.delete(c),
        contains: (c: string) => classes.has(c),
      },
      hasAttribute: (name: string) => restart && name === 'data-restart',
      offsetWidth: 0,
      get off() {
        return classes.has('off')
      },
    }
  }
  const anims = [el(true), el(), el()]
  const clicks: (() => void)[] = []
  const buttons = [0, 1].map(() => {
    const attrs: Record<string, string> = {}
    return {
      hidden: true,
      attrs,
      setAttribute: (name: string, value: string) => void (attrs[name] = value),
      addEventListener: (type: string, fn: () => void) => void (type === 'click' && clicks.push(fn)),
    }
  })
  const store: Record<string, string> = {}
  if (typeof stored === 'string') store[MOTION_KEY] = stored
  const localStorage = {
    getItem(key: string) {
      if (stored instanceof Error) throw stored
      return key in store ? store[key] : null
    },
    setItem(key: string, value: string) {
      if (stored instanceof Error) throw stored
      store[key] = value
    },
    removeItem(key: string) {
      if (stored instanceof Error) throw stored
      delete store[key]
    },
  }
  let callback: ((entries: { target: unknown; isIntersecting: boolean }[]) => void) | null = null
  class IntersectionObserver {
    constructor(fn: typeof callback) {
      callback = fn
    }
    observe() {}
  }
  const document = { querySelectorAll: (selector: string) => (selector === '.anim' ? anims : selector === '.motion-toggle' ? buttons : []) }
  const window = observer ? { IntersectionObserver } : {}
  new Function('window', 'document', 'localStorage', 'IntersectionObserver', MOTION_SCRIPT)(window, document, localStorage, IntersectionObserver)
  return {
    anims,
    buttons,
    store,
    click: () => clicks[0](),
    clickSecond: () => clicks[1](),
    view: (i: number, inView: boolean) => callback!([{ target: anims[i], isIntersecting: inView }]),
    pressed: () => buttons.map((b) => b.attrs['aria-pressed']),
  }
}

test('"Pause animations" shows once the script runs, and stops every animation, in view or not', () => {
  const p = motionPage()
  expect(p.buttons.every((b) => !b.hidden)).toBe(true)
  expect(p.pressed()).toEqual(['false', 'false'])
  // Out of view until the observer says otherwise; in view, running.
  expect(p.anims.map((a) => a.off)).toEqual([true, true, true])
  p.view(0, true)
  p.view(1, true)
  expect(p.anims.map((a) => a.off)).toEqual([false, false, true])

  p.click()
  expect(p.pressed()).toEqual(['true', 'true']) // both buttons say the same
  expect(p.anims.map((a) => a.off)).toEqual([true, true, true])
  // Coming into view doesn't start them while paused.
  p.view(2, true)
  expect(p.anims[2].off).toBe(true)
  expect(p.store[MOTION_KEY]).toBe('paused')

  // Pressed again (from the other button): those in view run again; the one out of view stays stopped.
  p.view(1, false)
  p.clickSecond()
  expect(p.pressed()).toEqual(['false', 'false'])
  expect(p.anims.map((a) => a.off)).toEqual([false, true, false])
  expect(p.store).toEqual({})
})

test('"Pause animations" is remembered on this device, and storage that throws changes nothing', () => {
  const p = motionPage({ stored: 'paused' })
  expect(p.pressed()).toEqual(['true', 'true'])
  p.view(0, true)
  expect(p.anims[0].off).toBe(true)

  const blocked = motionPage({ stored: new Error('blocked') })
  blocked.view(0, true)
  expect(blocked.anims[0].off).toBe(false)
  expect(() => blocked.click()).not.toThrow()
  expect(blocked.pressed()).toEqual(['true', 'true'])
  expect(blocked.anims[0].off).toBe(true)
})

test('without IntersectionObserver, the animations run unless paused', () => {
  const p = motionPage({ observer: false })
  expect(p.anims.map((a) => a.off)).toEqual([false, false, false])
  p.click()
  expect(p.anims.map((a) => a.off)).toEqual([true, true, true])
})
