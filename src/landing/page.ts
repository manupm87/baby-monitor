// La página de presentación, como HTML estático: se genera al construir (vite.config.ts), una por idioma.
// El contenido está en el HTML que llega del servidor, no lo pinta ningún script: lo leen igual un buscador,
// una vista previa de enlace y un navegador sin JavaScript. Los únicos scripts son dos líneas en línea: la
// que lleva a la versión web a quien llega con un enlace de emparejamiento o ya está vinculado, y la que
// ofrece el otro idioma.
//
// Las importaciones de este archivo llevan la extensión: lo carga también vite.config.ts, fuera del empaquetado.
import { CODE_ALPHABET, CODE_LENGTH, STORAGE_KEY } from '../house.ts'
import { DICTIONARIES, fill, type Lang } from '../texts.ts'
import { SHAPES, type IconName, type Shape } from '../ui/icons.ts'
import { APP_PATH, APP_STORE_URL, PAGE_PATH, REPO_URL, SITE_URL, STAY_QUERY } from './site.ts'
import { en } from './texts/en.ts'
import { es, type LandingKey } from './texts/es.ts'

export const LANDING_TEXTS: Readonly<Record<Lang, Readonly<Record<LandingKey, string>>>> = { es, en }

// Las anclas de las secciones, en el idioma de la página.
const IDS: Record<Lang, { how: string; privacy: string; versions: string }> = {
  es: { how: 'como-funciona', privacy: 'privacidad', versions: 'versiones' },
  en: { how: 'how-it-works', privacy: 'privacy', versions: 'versions' },
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

// Iconos que solo usa esta página, con el mismo trazo que los de src/ui/icons.ts.
const EXTRA_SHAPES = {
  bars: [['path', 'M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2']],
  code: [['path', 'M9 7l-5 5 5 5M15 7l5 5-5 5']],
  check: [['path', 'M5 12.5l4.5 4.5L19 7.5']],
  dot: [['circle', 12, 12, 3.5]],
  plug: [['path', 'M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0V8zM12 17v4']],
} satisfies Record<string, Shape[]>

type LandingIcon = IconName | keyof typeof EXTRA_SHAPES

function shapeHtml(s: Shape): string {
  if (s[0] === 'path') return `<path d="${s[1]}"/>`
  if (s[0] === 'circle') return `<circle cx="${s[1]}" cy="${s[2]}" r="${s[3]}"/>`
  return `<rect x="${s[1]}" y="${s[2]}" width="${s[3]}" height="${s[4]}" rx="${s[5]}"/>`
}

function icon(name: LandingIcon): string {
  const shapes: Shape[] = name in EXTRA_SHAPES ? EXTRA_SHAPES[name as keyof typeof EXTRA_SHAPES] : SHAPES[name as IconName]
  return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${shapes.map(shapeHtml).join('')}</svg>`
}

// Lo primero que se ejecuta en la raíz, antes de pintar nada. La versión web vivía aquí: los enlaces de
// emparejamiento ya repartidos (#casa=…) y los dispositivos ya vinculados siguen llegando a ella.
// - Con un código válido en el fragmento: a la versión web, con el fragmento tal cual.
// - Con un código guardado y sin nada tras "?": a la versión web.
// - Si no (o si el almacenamiento no se deja leer): se queda en la página de presentación.
// Solo lee; no guarda nada.
export const REDIRECT_SCRIPT = `(function(){try{var c='[${CODE_ALPHABET}]{${CODE_LENGTH}}',h=location.hash;if(new RegExp('[#&]casa='+c+'(&|$)').test(h))return location.replace('${APP_PATH}'+h);if(location.search)return;if(new RegExp('^'+c+'$').test(localStorage.getItem('${STORAGE_KEY}')||''))location.replace('${APP_PATH}')}catch(e){}})()`

// Enseña el aviso del otro idioma si el navegador prefiere ese (la misma regla que src/texts.ts: el primero
// de la lista que sea español o inglés; si no hay, inglés). No redirige: el idioma lo elige quien lee.
export const LANGUAGE_HINT_SCRIPT = `(function(){var n=navigator,l=n.languages&&n.languages.length?n.languages:[n.language||''],p='en',i,m;for(i=0;i<l.length;i++){m=/^(es|en)(-|$)/i.exec(String(l[i]).trim());if(m){p=m[1].toLowerCase();break}}if(p!==document.documentElement.lang)document.getElementById('lang-hint').hidden=false})()`

// Las animaciones (.anim) solo corren a la vista: fuera de ella se paran (clase `off`), para no gastar
// batería. La del emparejamiento (data-restart) vuelve a empezar desde el primer paso cada vez que entra.
// Sin este script (o sin IntersectionObserver) corren siempre, que también vale.
export const MOTION_SCRIPT = `(function(){if(!('IntersectionObserver' in window))return;var o=new IntersectionObserver(function(es){es.forEach(function(e){var t=e.target,c=t.classList;if(!e.isIntersecting)return c.add('off');if(c.contains('off')&&t.hasAttribute('data-restart')){c.add('reset');void t.offsetWidth;c.remove('reset')}c.remove('off')})},{threshold:0.15});[].forEach.call(document.querySelectorAll('.anim'),function(el){o.observe(el)})})()`

export type LandingOptions = {
  // La ficha del App Store; por defecto, la de site.ts. `null`: la aplicación aún no está publicada.
  storeUrl?: string | null
}

// La habitación a oscuras de las ilustraciones: una cuna a la luz de una lamparilla. `id` distingue los
// degradados cuando hay dos en la misma página.
function scene(id: string): string {
  return `<svg class="scene" viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
<defs><radialGradient id="lamp-${id}" cx="0.84" cy="0.22" r="0.8"><stop offset="0" stop-color="#f4b56a" stop-opacity="0.6"/><stop offset="0.4" stop-color="#8a6250" stop-opacity="0.32"/><stop offset="1" stop-color="#1c1826" stop-opacity="0"/></radialGradient></defs>
<rect width="320" height="180" fill="#1c1826"/><rect width="320" height="180" fill="url(#lamp-${id})"/>
<path d="M0 138h320v42H0z" fill="#120f18" opacity="0.55"/>
<path d="M62 132c18-22 52-30 96-28 40 2 70 10 96 28z" fill="#9c8792" opacity="0.6"/>
<circle cx="98" cy="112" r="15" fill="#e2c4a6" opacity="0.72"/>
<g fill="none" stroke="#d9c6b3" stroke-linecap="round"><path d="M34 62v100M286 62v100" stroke-width="5" stroke-opacity="0.6"/><path d="M34 76h252M34 146h252" stroke-width="4" stroke-opacity="0.55"/><path d="M70 76v70M106 76v70M142 76v70M178 76v70M214 76v70M250 76v70" stroke-width="3" stroke-opacity="0.3"/></g>
</svg>`
}

// Las barras de sonido de la ilustración: silencio y, al final, un rato de ruido (alturas en %).
const BARS = [8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 44, 8, 8, 8, 62, 96, 88, 70, 92, 100, 84]

function pill(text: string, extra = '', glyph?: LandingIcon): string {
  return `<span class="pill ${extra}">${glyph ? icon(glyph) : '<span class="dot"></span>'}${escapeHtml(text)}</span>`
}

// Barras de sonido que se mueven: cada una con su altura, su ritmo y su desfase, siempre los mismos.
function liveBars(n: number): string {
  const bar = (i: number) =>
    `<i style="height:${30 + ((i * 29) % 70)}%;--t:${(0.6 + ((i * 37) % 7) / 10).toFixed(1)}s;--d:-${(((i * 53) % 10) / 10).toFixed(1)}s"></i>`
  return `<span class="bars bars-live">${Array.from({ length: n }, (_, i) => bar(i)).join('')}</span>`
}

// Un dibujo con aspecto de código QR (tres esquinas y módulos sueltos, siempre los mismos). Es decoración:
// no codifica nada.
function qrArt(): string {
  const N = 21
  const corner = (x: number, y: number) => (x < 7 && y < 7) || (x >= N - 7 && y < 7) || (x < 7 && y >= N - 7)
  let d = ''
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      if (corner(x, y) || (x < 8 && y < 8) || (x >= N - 8 && y < 8) || (x < 8 && y >= N - 8)) continue
      if ((x * 7 + y * 13 + ((x * y) % 5) * 3) % 3 === 0) d += `M${x} ${y}h1v1h-1z`
    }
  const eye = (x: number, y: number) => `M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5zM${x + 2} ${y + 2}h3v3h-3z`
  return `<svg class="qr" viewBox="-1 -1 ${N + 2} ${N + 2}" aria-hidden="true" focusable="false"><path fill-rule="evenodd" d="${eye(0, 0)}${eye(N - 7, 0)}${eye(0, N - 7)}${d}"/></svg>`
}

// La animación del emparejamiento: dos dispositivos y lo que pasa entre ellos, en cuatro tiempos que se
// repiten (src/landing/style.css, "El emparejamiento, animado"). Los tres pasos de al lado se encienden a
// la vez que su tiempo. Sin movimiento (prefers-reduced-motion), queda el último: los dos en directo.
function flowStage(lang: Lang, label: string, internet: string): string {
  const A = DICTIONARIES[lang]
  const device = (side: 'a' | 'b', glyph: LandingIcon, name: string, layers: string) =>
    `<div class="device device-${side}"><div class="screen">${layers}</div><span class="device-name">${icon(glyph)}${escapeHtml(name)}</span></div>`
  const camera = device(
    'a',
    'camera',
    A['botón cámara'],
    `<div class="layer a-live"><div class="shot">${scene('flow-a')}<div class="over">${pill(A['cámara emitiendo'], 'pill-rec')}</div></div><div class="mini-actions">${icon('flip')}${icon('moon')}${icon('qr')}</div></div>
<div class="layer a-home"><span class="mini-mode">${icon('eye')}</span><span class="mini-mode mini-mode-accent">${icon('camera')}<i class="tap"></i></span></div>
<div class="layer a-qr">${qrArt()}</div>`,
  )
  const viewer = device(
    'b',
    'eye',
    A['botón ver'],
    `<div class="layer b-live"><div class="shot shot-glow">${scene('flow-b')}<div class="over">${pill(A['ver directo'], 'pill-live')}</div></div>${liveBars(12)}</div>
<div class="layer b-idle"><span class="mark"></span></div>
<div class="layer b-scan"><span class="finder">${qrArt()}<i class="scanline"></i></span><span class="linked">${icon('check')}</span></div>
<div class="layer b-search"><span class="ring">${icon('eye')}</span><span class="search-text">${escapeHtml(A['ver buscando'])}</span></div>`,
  )
  const net = `<div class="lane-net"><span class="node">${icon('globe')}</span><span class="lane-label">${escapeHtml(internet)}</span></div><i class="packet packet-1">${icon('key')}</i><i class="packet packet-2">${icon('key')}</i>`
  const wifi = `<div class="lane-wifi"><span class="wire"><i></i><i></i><i></i></span><span class="lane-label lane-ok">${icon('shield')}${escapeHtml(A['red local'])}</span></div>`
  return `<div class="stage-box"><div class="stage" role="img" aria-label="${escapeHtml(label)}">${camera}${net}${wifi}${viewer}</div></div>`
}

// La demostración animada de cada función, en la cabecera de su tarjeta. Decoración: lo cuenta el texto.
type Demo = 'alarm' | 'sound' | 'night' | 'lan' | 'viewers' | 'dim'
function demo(kind: Demo, lang: Lang): string {
  const A = DICTIONARIES[lang]
  const live = pill(A['ver directo'], 'pill-live')
  const art: Record<Demo, () => string> = {
    alarm: () =>
      `${scene('demo-alarm')}<div class="over">${live}</div><div class="alarm">${icon('no-signal')}<b>${escapeHtml(A['ver sin señal'])}</b></div>`,
    sound: () => `<span class="halo"></span>${liveBars(20)}`,
    night: () => `<span class="night-scene">${scene('demo-night')}</span><div class="over"><span class="pill chip-night">${icon('moon')}${escapeHtml(A['botón noche'])}</span></div>`,
    lan: () =>
      `<span class="lan-out">${icon('globe')}<i class="lan-cross"></i></span><span class="lan-link"><span class="lan-dev">${icon('camera')}</span><span class="wire"><i></i><i></i></span><span class="lan-dev">${icon('eye')}</span></span><span class="pill pill-ok">${icon('shield')}${escapeHtml(A['red local'])}</span>`,
    viewers: () =>
      `<span class="lan-dev lan-dev-accent">${icon('camera')}</span><span class="wire"><i></i><i></i></span><span class="crowd"><span class="lan-dev">${icon('eye')}</span><span class="lan-dev">${icon('eye')}</span><span class="lan-dev">${icon('eye')}</span></span>`,
    dim: () => `${scene('demo-dim')}<span class="dimmer"></span><div class="over">${pill(A['cámara emitiendo'], 'pill-rec')}</div><i class="tap"></i>`,
  }
  return `<div class="demo demo-${kind}" aria-hidden="true">${art[kind]()}</div>`
}

// Las dos pantallas de la portada, dibujadas con los rótulos de verdad de la aplicación (src/texts).
function heroArt(lang: Lang, label: string): string {
  const A = DICTIONARIES[lang]
  const action = (glyph: LandingIcon, text: string) => `<span class="action">${icon(glyph)}${escapeHtml(text)}</span>`
  const camera = `<div class="phone phone-back"><div class="shot">${scene('camera')}<div class="over">${pill(A['cámara emitiendo'], 'pill-rec')}${pill(fill(A['cámara viendo'], { n: 1 }), '', 'eye')}</div></div>
<div class="tray actions">${action('flip', A['acción girar'])}${action('moon', A['acción noche'])}${action('qr', A['acción añadir'])}</div></div>`
  const viewer = `<div class="phone phone-front"><div class="shot shot-glow">${scene('viewer')}<div class="over">${pill(A['ver directo'], 'pill-live')}${pill(A['red local'], 'pill-ok', 'shield')}</div></div>
<div class="tray"><div class="meter"><span class="meter-label">${escapeHtml(A['sonido'])}</span><span class="bars">${BARS.map((b) => `<i style="height:${b}%"></i>`).join('')}</span></div>
<div class="night"><span class="night-button">${icon('moon')}${escapeHtml(A['botón noche'])}</span><span class="slider">${icon('sun')}<i></i></span></div>
<span class="night-state">${escapeHtml(A['noche desactivado'])}</span></div></div>`
  return `<div class="hero-art" role="img" aria-label="${escapeHtml(label)}">${camera}${viewer}</div>`
}

export function renderLanding(lang: Lang, { storeUrl = APP_STORE_URL }: LandingOptions = {}): { head: string; body: string } {
  const L = LANDING_TEXTS[lang]
  const t = (key: LandingKey) => escapeHtml(L[key])
  const other: Lang = lang === 'es' ? 'en' : 'es'
  const ids = IDS[lang]
  // Los enlaces entre páginas son relativos: la web se sirve desde una subcarpeta (GitHub Pages).
  const up = lang === 'es' ? '' : '../'
  const app = `${up}${APP_PATH}`
  const otherHref = other === 'en' ? PAGE_PATH.en : `${up}${STAY_QUERY}`
  const url = SITE_URL + PAGE_PATH[lang]
  const available = storeUrl !== null

  const structured = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: DICTIONARIES[lang]['título'],
    url: SITE_URL + APP_PATH,
    description: L['meta descripción'],
    applicationCategory: 'LifestyleApplication',
    operatingSystem: 'iOS 16.4+',
    browserRequirements: 'Safari 16.4+',
    inLanguage: ['es', 'en'],
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
    publisher: { '@type': 'Organization', name: 'Dobra Tech Labs SL' },
  }

  const head = `<meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    ${lang === 'es' ? `<script>${REDIRECT_SCRIPT}</script>` : ''}
    <meta name="theme-color" content="#16131d" />
    <meta name="color-scheme" content="dark" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <title>${t('meta título')}</title>
    <meta name="description" content="${t('meta descripción')}" />
    <link rel="canonical" href="${url}" />
    <link rel="alternate" hreflang="es" href="${SITE_URL}${PAGE_PATH.es}" />
    <link rel="alternate" hreflang="en" href="${SITE_URL}${PAGE_PATH.en}" />
    <link rel="alternate" hreflang="x-default" href="${SITE_URL}${PAGE_PATH.en}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${escapeHtml(DICTIONARIES[lang]['título'])}" />
    <meta property="og:title" content="${t('meta título')}" />
    <meta property="og:description" content="${t('meta descripción')}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:locale" content="${lang === 'es' ? 'es_ES' : 'en_US'}" />
    <meta property="og:image" content="${SITE_URL}og-${lang}.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <script type="application/ld+json">${JSON.stringify(structured).replace(/</g, '\\u003c')}</script>
    <link rel="stylesheet" href="/src/landing/style.css" />`

  const step = (n: number, title: LandingKey, text: LandingKey) =>
    `<li class="step step-${n}"><span class="step-n" aria-hidden="true">${n}</span><div><h3>${t(title)}</h3><p>${t(text)}</p></div></li>`

  const feature = (glyph: LandingIcon, title: LandingKey, text: LandingKey, link = '') =>
    `<li class="feature"><span class="feature-icon">${icon(glyph)}</span><h3>${t(title)}</h3><p>${t(text)}</p>${link}</li>`

  // Una función de la aplicación: arriba, su demostración animada; debajo, el icono, el título y el texto.
  const animated = (kind: Demo, glyph: LandingIcon, title: LandingKey, text: LandingKey) =>
    `<li class="feature feature-demo anim">${demo(kind, lang)}<h3>${icon(glyph)}<span>${t(title)}</span></h3><p>${t(text)}</p></li>`

  const points = (glyph: LandingIcon, keys: LandingKey[]) =>
    `<ul class="points" role="list">${keys.map((key) => `<li>${icon(glyph)}<span>${t(key)}</span></li>`).join('')}</ul>`

  const question = (q: LandingKey, a: LandingKey) =>
    `<details class="question"><summary><span>${t(q)}</span>${icon('chevron')}</summary><p>${t(a)}</p></details>`

  const external = (href: string, text: string, className = '') =>
    `<a${className ? ` class="${className}"` : ''} href="${escapeHtml(href)}" rel="noopener">${text}</a>`

  // La segunda acción de la portada: con ficha en el App Store, la descarga; sin ella, la sección que la cuenta.
  const heroApp = available
    ? external(storeUrl, t('aplicación descargar'), 'btn')
    : `<a class="btn" href="#${ids.versions}">${t('portada aplicación')}<span class="tag">${t('aplicación etiqueta')}</span></a>`

  const body = `<p class="lang-hint" id="lang-hint" lang="${other}" hidden>${t('otro idioma aviso')} <a href="${otherHref}">${t('otro idioma ir')}</a></p>
    <script>${LANGUAGE_HINT_SCRIPT}</script>
    <header class="top">
      <a class="logo" href="#top"><span class="mark" aria-hidden="true"></span>${escapeHtml(DICTIONARIES[lang]['título'])}</a>
      <nav class="nav" aria-label="${t('nav nombre')}">
        <a href="#${ids.how}">${t('nav cómo')}</a>
        <a href="#${ids.privacy}">${t('nav privacidad')}</a>
        <a href="#${ids.versions}">${t('nav versiones')}</a>
        <a href="${otherHref}" lang="${other}" hreflang="${other}">${t('otro idioma')}</a>
      </nav>
      <a class="btn btn-accent btn-small" href="${app}">${t('nav abrir')}</a>
    </header>
    <main id="top">
      <section class="hero">
        <div class="hero-text">
          <p class="eyebrow">${t('portada antetítulo')}</p>
          <h1>${t('portada título')}</h1>
          <p class="lead">${t('portada texto')}</p>
          <div class="cta">
            <a class="btn btn-accent" href="${app}">${t('portada usar')}${icon('chevron')}</a>
            ${heroApp}
          </div>
          <p class="hero-note">${t('portada nota')}</p>
        </div>
        ${heroArt(lang, L['portada imagen'])}
      </section>

      <section class="band" id="${ids.how}" aria-labelledby="${ids.how}-title">
        <header class="section-head">
          <h2 id="${ids.how}-title">${t('pasos título')}</h2>
          <p>${t('pasos texto')}</p>
        </header>
        <div class="flow anim" data-restart>
          ${flowStage(lang, L['flujo imagen'], L['flujo internet'])}
          <ol class="steps" role="list">
            ${step(1, 'paso 1 título', 'paso 1 texto')}
            ${step(2, 'paso 2 título', 'paso 2 texto')}
            ${step(3, 'paso 3 título', 'paso 3 texto')}
          </ol>
        </div>
      </section>

      <section class="band" aria-labelledby="features-title">
        <header class="section-head">
          <h2 id="features-title">${t('funciones título')}</h2>
          <p>${t('funciones texto')}</p>
        </header>
        <ul class="features" role="list">
          ${animated('alarm', 'no-signal', 'función alarma título', 'función alarma texto')}
          ${animated('sound', 'bars', 'función sonido título', 'función sonido texto')}
          ${animated('night', 'moon', 'función noche título', 'función noche texto')}
          ${animated('lan', 'shield', 'función red título', 'función red texto')}
          ${animated('viewers', 'eye', 'función espectadores título', 'función espectadores texto')}
          ${animated('dim', 'camera', 'función cámara título', 'función cámara texto')}
        </ul>
      </section>

      <section class="band band-surface" id="${ids.privacy}" aria-labelledby="${ids.privacy}-title">
        <header class="section-head">
          <h2 id="${ids.privacy}-title">${t('privacidad título')}</h2>
          <p>${t('privacidad texto')}</p>
        </header>
        <ul class="features features-wide" role="list">
          ${feature('no-record', 'privacidad nada título', 'privacidad nada texto')}
          ${feature('wifi', 'privacidad directo título', 'privacidad directo texto')}
          ${feature('globe', 'privacidad internet título', 'privacidad internet texto')}
          ${feature('code', 'privacidad código título', 'privacidad código texto', external(REPO_URL, `${t('privacidad código enlace')}${icon('chevron')}`, 'more'))}
        </ul>
      </section>

      <section class="band" id="${ids.versions}" aria-labelledby="${ids.versions}-title">
        <header class="section-head">
          <h2 id="${ids.versions}-title">${t('versiones título')}</h2>
          <p>${t('versiones texto')}</p>
        </header>
        <div class="versions">
          <article class="version version-accent" aria-labelledby="web-title">
            <p class="tag tag-ok">${t('web etiqueta')}</p>
            <h3 id="web-title">${t('web nombre')}</h3>
            <p>${t('web texto')}</p>
            ${points('check', ['web punto 1', 'web punto 2', 'web punto 3', 'web punto 4'])}
            <a class="btn btn-accent" href="${app}">${t('web abrir')}${icon('chevron')}</a>
          </article>
          <article class="version" aria-labelledby="native-title">
            <p class="tag${available ? ' tag-ok' : ''}">${t(available ? 'aplicación etiqueta disponible' : 'aplicación etiqueta')}</p>
            <h3 id="native-title">${t('aplicación nombre')}</h3>
            <p>${t('aplicación texto')}</p>
            ${points('dot', ['aplicación punto 1', 'aplicación punto 2', 'aplicación punto 3', 'aplicación punto 4'])}
            <p class="version-note">${available ? '' : `${t('aplicación nota')} `}${t('aplicación aparte')}</p>
            ${available ? external(storeUrl, t('aplicación descargar'), 'btn btn-accent') : external(REPO_URL, `${t('aplicación seguir')}${icon('chevron')}`, 'btn')}
          </article>
          <article class="version version-later" aria-labelledby="android-title">
            <p class="tag tag-later">${t('android etiqueta')}</p>
            <h3 id="android-title">${t('android nombre')}</h3>
            <p>${t('android texto')}</p>
            ${points('dot', ['android punto 1', 'android punto 2', 'android punto 3'])}
            <p class="version-note">${t('android nota')}</p>
          </article>
        </div>
      </section>

      <section class="band band-split" aria-labelledby="needs-title">
        <div>
          <h2 id="needs-title">${t('requisitos título')}</h2>
          ${points('check', ['requisito 1', 'requisito 2', 'requisito 3', 'requisito 4'])}
        </div>
        <div>
          <h2 id="faq-title">${t('preguntas título')}</h2>
          <div class="questions" role="group" aria-labelledby="faq-title">
            ${question('pregunta fuera', 'respuesta fuera')}
            ${question('pregunta graba', 'respuesta graba')}
            ${question('pregunta internet', 'respuesta internet')}
            ${question('pregunta corte', 'respuesta corte')}
            ${question('pregunta precio', 'respuesta precio')}
            ${question('pregunta fecha', available ? 'respuesta fecha disponible' : 'respuesta fecha')}
            ${question('pregunta android', 'respuesta android')}
            ${question('pregunta supervisión', 'respuesta supervisión')}
          </div>
        </div>
      </section>

      <section class="band closing" aria-labelledby="closing-title">
        <span class="mark mark-big" aria-hidden="true"></span>
        <h2 id="closing-title">${t('cierre título')}</h2>
        <p>${t('cierre texto')}</p>
        <a class="btn btn-accent" href="${app}">${t('portada usar')}${icon('chevron')}</a>
      </section>
    </main>
    <footer class="foot">
      <p class="foot-note">${escapeHtml(DICTIONARIES[lang]['aviso apoyo'])}</p>
      <p class="foot-links">
        <span>${t('pie derechos')}</span>
        ${external(REPO_URL, t('pie código'))}
        ${external(`${REPO_URL}/blob/main/LICENSE.md`, t('pie licencia'))}
        <a href="${otherHref}" lang="${other}" hreflang="${other}">${t('otro idioma')}</a>
      </p>
    </footer>
    <script>${MOTION_SCRIPT}</script>`

  return { head, body }
}

// El idioma de una página de presentación por su ruta dentro de la web ("/index.html", "/en/index.html");
// `null` si la ruta no es de una (la versión web, en app/).
export function landingLanguage(path: string): Lang | null {
  const clean = path.replace(/^\/+/, '')
  for (const lang of Object.keys(PAGE_PATH) as Lang[]) if (clean === `${PAGE_PATH[lang]}index.html`) return lang
  return null
}
