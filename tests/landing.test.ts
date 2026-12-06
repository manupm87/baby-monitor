import { test, expect } from 'vitest'
import { generateCode, STORAGE_KEY } from '../src/house'
import { LANDING_TEXTS, LANGUAGE_HINT_SCRIPT, REDIRECT_SCRIPT, landingLanguage, renderLanding } from '../src/landing/page'
import { APP_PATH, REPO_URL, SITE_URL, STAY_QUERY, landingFromApp } from '../src/landing/site'
import { en } from '../src/landing/texts/en'
import { es } from '../src/landing/texts/es'
import { DICTIONARIES } from '../src/texts'

const page = (lang: 'es' | 'en', storeUrl: string | null = null) => {
  const { head, body } = renderLanding(lang, { storeUrl })
  return { head, body, all: head + body }
}
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])

test('la página de presentación tiene las mismas claves en español y en inglés, y ninguna vacía', () => {
  expect(Object.keys(en).sort()).toEqual(Object.keys(es).sort())
  expect(LANDING_TEXTS).toEqual({ es, en })
  for (const dict of [es, en]) for (const text of Object.values(dict)) expect(text.trim()).not.toBe('')
  // Solo coincide lo que no se traduce.
  const same = (Object.keys(es) as (keyof typeof es)[]).filter((k) => es[k] === en[k])
  expect(same).toEqual(['pie derechos'])
})

test('el inglés sigue el glosario: "device" y no "phone" (salvo iPhone), sin exclamaciones, "Wi-Fi" así escrito', () => {
  // El aviso del otro idioma va en ese idioma: en la página inglesa, en español.
  const { 'otro idioma': _name, 'otro idioma aviso': _hint, 'otro idioma ir': _go, ...english } = en
  for (const text of Object.values(english)) {
    expect(text).not.toMatch(/\bphones?\b/i) // "iPhone" y "microphone" sí
    expect(text).not.toContain('!')
    expect(text).not.toMatch(/\bwifi\b|WiFi|Wi-fi|wi-fi|Wifi/)
    expect(text).not.toMatch(/["']/) // comillas tipográficas
  }
})

test('el español sigue el glosario: «aplicación» sin abreviar, comillas «…», sin exclamaciones', () => {
  const { 'otro idioma': _name, 'otro idioma aviso': _hint, 'otro idioma ir': _go, ...spanish } = es
  for (const text of Object.values(spanish)) {
    expect(text.replace('App Store', '')).not.toMatch(/\bapps?\b/i) // "App Store" es un nombre propio
    expect(text).not.toMatch(/["'“”¡!]/)
    expect(text).not.toMatch(/\b(móvil|teléfono)/i)
  }
})

test('cada idioma se genera con su texto, y todos los textos de su diccionario salen en la página', () => {
  // Estos solo salen con la aplicación ya publicada. ('aplicación etiqueta disponible' también, pero su
  // palabra está dentro de la etiqueta de la versión web: lo comprueba la prueba de la ficha del App Store.)
  const onlyWhenAvailable = ['aplicación descargar', 'respuesta fecha disponible']
  const escaped = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  for (const lang of ['es', 'en'] as const) {
    const { all } = page(lang)
    for (const [key, text] of Object.entries(LANDING_TEXTS[lang])) {
      if (key === 'aplicación etiqueta disponible') continue
      expect([key, all.includes(escaped(text))]).toEqual([key, !onlyWhenAvailable.includes(key)])
    }
    // El nombre, el aviso de que es un apoyo y los rótulos de la ilustración son los de la aplicación.
    for (const key of ['título', 'aviso apoyo', 'ver directo', 'red local', 'cámara emitiendo'] as const)
      expect(all).toContain(DICTIONARIES[lang][key])
  }
})

test('la cabecera de cada página lleva su dirección canónica, las dos alternativas de idioma y la imagen', () => {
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
  // Los datos estructurados son JSON válido y apuntan a la versión web.
  const json = /<script type="application\/ld\+json">(.*?)<\/script>/.exec(spanish)![1]
  expect(JSON.parse(json)).toMatchObject({ '@type': 'WebApplication', url: `${SITE_URL}${APP_PATH}`, offers: { price: '0' } })
})

test('los enlaces entre páginas son relativos: la versión web, el otro idioma y las anclas de la propia página', () => {
  const spanish = page('es').body
  const english = page('en').body
  expect(hrefs(spanish).filter((h) => h === APP_PATH)).toHaveLength(4) // cabecera, portada, tarjeta y cierre
  expect(hrefs(english).filter((h) => h === `../${APP_PATH}`)).toHaveLength(4)
  expect(hrefs(spanish)).toContain('en/')
  // De la inglesa a la española, con STAY_QUERY: un dispositivo vinculado no debe saltar a la versión web.
  expect(hrefs(english)).toContain(`../${STAY_QUERY}`)
  for (const body of [spanish, english]) {
    for (const href of hrefs(body)) {
      // Nada absoluto dentro de la web (se sirve desde una subcarpeta).
      expect(href.startsWith('/')).toBe(false)
      if (href.startsWith('#')) expect(body).toMatch(new RegExp(`id="${href.slice(1)}"`))
    }
  }
})

test('desde la versión web, "Acerca de" lleva a la página de presentación de su idioma', () => {
  expect(landingFromApp('es')).toBe(`../${STAY_QUERY}`)
  expect(landingFromApp('en')).toBe('../en/')
})

test('sin ficha en el App Store: "En desarrollo", el repositorio y ninguna descarga', () => {
  const { all } = page('es')
  expect(all).toContain(es['aplicación etiqueta'])
  expect(all).toContain(es['aplicación nota'])
  expect(all).toContain(es['respuesta fecha'])
  expect(all).toContain(es['aplicación seguir'])
  expect(all).not.toContain(es['aplicación descargar'])
  expect(all).not.toContain('apps.apple.com')
  // Lo único de fuera de la web es el repositorio.
  expect(hrefs(page('es').body).filter((h) => /^https?:/.test(h)).every((h) => h.startsWith(REPO_URL))).toBe(true)
})

test('la aplicación para Android sale como desarrollo futuro: sin fecha, sin enlace y también con la de iPhone ya publicada', () => {
  for (const lang of ['es', 'en'] as const) {
    const L = LANDING_TEXTS[lang]
    for (const store of [null, 'https://apps.apple.com/app/id0000000000']) {
      const { body } = page(lang, store)
      const card = /<article class="version version-later"[^>]*>(.*?)<\/article>/s.exec(body)![1]
      expect(card).toContain(`<p class="tag tag-later">${L['android etiqueta']}</p>`)
      expect(card).toContain(L['android nombre'])
      expect(card).toContain(L['android nota'])
      expect(hrefs(card)).toEqual([])
      expect(body).toContain(L['respuesta android'])
    }
  }
})

test('la animación del emparejamiento lleva su descripción, y cada función su demostración, que es decoración', () => {
  for (const lang of ['es', 'en'] as const) {
    const { body } = page(lang)
    expect(body).toContain(`<div class="stage" role="img" aria-label="${LANDING_TEXTS[lang]['flujo imagen']}">`)
    // Los tres pasos van dentro de la animación (se encienden con ella), numerados.
    expect(body.match(/<li class="step step-[123]">/g)).toHaveLength(3)
    expect(body.match(/<div class="demo demo-\w+" aria-hidden="true">/g)).toHaveLength(6)
    // Los degradados de cada dibujo de la habitación no se repiten.
    const ids = [...body.matchAll(/ id="([^"]+)"/g)].map((m) => m[1])
    expect(new Set(ids).size).toBe(ids.length)
  }
})

test('con ficha en el App Store: el botón de descarga, "Disponible", y sin el aviso de que no está disponible', () => {
  const store = 'https://apps.apple.com/app/id0000000000'
  for (const lang of ['es', 'en'] as const) {
    const L = LANDING_TEXTS[lang]
    const { body } = page(lang, store)
    expect(hrefs(body).filter((h) => h === store)).toHaveLength(2) // portada y tarjeta
    expect(body).toContain(L['aplicación descargar'])
    expect(body).toContain(L['aplicación etiqueta disponible'])
    expect(body).toContain(L['respuesta fecha disponible'])
    expect(body).toContain(`<p class="tag tag-ok">${L['aplicación etiqueta disponible']}</p>`)
    expect(body).not.toContain(L['aplicación etiqueta'])
    expect(body).not.toContain(L['aplicación nota'])
    expect(body).not.toContain(L['respuesta fecha'])
    // Sigue diciendo que no se emparejan entre sí.
    expect(body).toContain(L['aplicación aparte'])
  }
})

test('qué ruta es una página de presentación', () => {
  expect(landingLanguage('/index.html')).toBe('es')
  expect(landingLanguage('/en/index.html')).toBe('en')
  expect(landingLanguage('index.html')).toBe('es')
  expect(landingLanguage('/app/index.html')).toBeNull()
  expect(landingLanguage('/scripts/relays/index.html')).toBeNull()
})

// El script de la raíz, ejecutado con una dirección y un almacenamiento de mentira: a dónde manda.
function redirect(hash: string, search: string, stored: string | null | Error): string | null {
  let target: string | null = null
  const location = { hash, search, replace: (to: string) => void (target = to) }
  const localStorage = {
    getItem(key: string) {
      if (stored instanceof Error) throw stored
      return key === STORAGE_KEY ? stored : null
    },
  }
  new Function('location', 'localStorage', REDIRECT_SCRIPT)(location, localStorage)
  return target
}

test('solo la raíz (español) lleva el script que redirige', () => {
  expect(page('es').head).toContain(`<script>${REDIRECT_SCRIPT}</script>`)
  expect(page('en').head).not.toContain('location.replace')
})

test('un enlace de emparejamiento antiguo (en la raíz) va a la versión web con su fragmento intacto', () => {
  const code = generateCode()
  expect(redirect(`#casa=${code}&modo=ver`, '', null)).toBe(`${APP_PATH}#casa=${code}&modo=ver`)
  expect(redirect(`#casa=${code}`, '', null)).toBe(`${APP_PATH}#casa=${code}`)
  expect(redirect(`#modo=ver&casa=${code}`, '', null)).toBe(`${APP_PATH}#modo=ver&casa=${code}`)
  // También si llega con algo tras "?" o sin poder leer el almacenamiento.
  expect(redirect(`#casa=${code}&modo=ver`, STAY_QUERY, null)).toBe(`${APP_PATH}#casa=${code}&modo=ver`)
  expect(redirect(`#casa=${code}`, '', new Error('bloqueado'))).toBe(`${APP_PATH}#casa=${code}`)
})

test('un dispositivo vinculado que abre la raíz va a la versión web; con "?info", se queda', () => {
  const code = generateCode()
  expect(redirect('', '', code)).toBe(APP_PATH)
  expect(redirect('#como-funciona', '', code)).toBe(APP_PATH)
  expect(redirect('', STAY_QUERY, code)).toBeNull()
  expect(redirect('#versiones', STAY_QUERY, code)).toBeNull()
})

test('sin vincular, con un código que no vale o sin almacenamiento, la raíz se queda en la página de presentación', () => {
  expect(redirect('', '', null)).toBeNull()
  expect(redirect('#versiones', '', null)).toBeNull()
  expect(redirect('', '', 'no-es-un-codigo')).toBeNull()
  expect(redirect('', '', generateCode() + 'a')).toBeNull()
  expect(redirect('', '', new Error('bloqueado'))).toBeNull()
  // Un fragmento con un código inválido no cuenta: letras que el alfabeto no tiene, o de otra longitud.
  expect(redirect('#casa=iiiiiiiiiiiiiiiiiiii', '', null)).toBeNull()
  expect(redirect(`#casa=${generateCode().slice(1)}`, '', null)).toBeNull()
  expect(redirect(`#micasa=${generateCode()}`, '', null)).toBeNull()
})

// El aviso del otro idioma: se enseña solo si el navegador prefiere el otro.
function hintShown(pageLang: 'es' | 'en', languages: string[] | undefined, language?: string): boolean {
  const hint = { hidden: true }
  const navigator = { languages, language }
  const document = { documentElement: { lang: pageLang }, getElementById: () => hint }
  new Function('navigator', 'document', LANGUAGE_HINT_SCRIPT)(navigator, document)
  return !hint.hidden
}

test('el aviso del otro idioma sale solo cuando el navegador prefiere el otro (la regla de src/texts.ts)', () => {
  expect(hintShown('es', ['es-ES', 'en'])).toBe(false)
  expect(hintShown('es', ['en-GB', 'es'])).toBe(true)
  expect(hintShown('es', ['fr', 'de'])).toBe(true) // ni español ni inglés: inglés
  expect(hintShown('es', ['ca', 'es'])).toBe(false)
  expect(hintShown('en', ['en-US'])).toBe(false)
  expect(hintShown('en', ['es-419', 'en'])).toBe(true)
  expect(hintShown('en', ['fr'])).toBe(false)
  // Sin `languages`, vale `language`.
  expect(hintShown('es', undefined, 'en-US')).toBe(true)
  expect(hintShown('es', [], 'es-MX')).toBe(false)
})
