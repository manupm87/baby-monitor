// The landing page, as static HTML: generated at build time (vite.config.ts), one per language.
// The content is in the HTML the server sends, no script paints it: a search engine, a link preview and a
// browser without JavaScript all read it the same. The only scripts are two inline lines: the one that sends
// whoever arrives with a pairing link or is already paired to the web version, and the one that offers the
// other language.
//
// This file's imports carry the extension: vite.config.ts loads it too, outside the bundle.
import { CODE_ALPHABET, CODE_LENGTH, LEGACY_STORAGE_KEY, STORAGE_KEY } from '../house.ts'
import { DICTIONARIES, fill, type Lang } from '../texts.ts'
import { SHAPES, type IconName, type Shape } from '../ui/icons.ts'
import { APP_PATH, APP_STORE_URL, CONTACT_EMAIL, IOS_PRIVACY_PATH, PAGE_PATH, REPO_URL, SITE_URL, STAY_QUERY } from './site.ts'
import { en, type LandingKey } from './texts/en.ts'
import { es } from './texts/es.ts'

export const LANDING_TEXTS: Readonly<Record<Lang, Readonly<Record<LandingKey, string>>>> = { es, en }

// The section anchors, in the page's language (they are public URL fragments).
const IDS: Record<Lang, { how: string; privacy: string; versions: string }> = {
  es: { how: 'como-funciona', privacy: 'privacidad', versions: 'versiones' },
  en: { how: 'how-it-works', privacy: 'privacy', versions: 'versions' },
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

// Icons only this page uses, with the same stroke as those in src/ui/icons.ts.
const EXTRA_SHAPES = {
  bars: [['path', 'M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2']],
  code: [['path', 'M9 7l-5 5 5 5M15 7l5 5-5 5']],
  check: [['path', 'M5 12.5l4.5 4.5L19 7.5']],
  dot: [['circle', 12, 12, 3.5]],
  plug: [['path', 'M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0V8zM12 17v4']],
  pause: [['path', 'M9 6v12M15 6v12']],
  play: [['path', 'M8 5.5v13l11-6.5z']],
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

// The first thing that runs at the root, before anything is painted. The web version used to live here:
// pairing links already handed out (#casa=… from earlier versions, or #house=…) and devices already paired
// keep reaching it.
// - With a valid code in the fragment: to the web version, with the fragment as is.
// - With a stored code (under the current key or the legacy one) and nothing after "?": to the web version.
// - Otherwise (or if storage can't be read): it stays on the landing page.
// It only reads; it stores nothing.
export const REDIRECT_SCRIPT = `(function(){try{var c='[${CODE_ALPHABET}]{${CODE_LENGTH}}',h=location.hash,r=new RegExp('^'+c+'$');if(new RegExp('[#&](house|casa)='+c+'(&|$)').test(h))return location.replace('${APP_PATH}'+h);if(location.search)return;if(r.test(localStorage.getItem('${STORAGE_KEY}')||'')||r.test(localStorage.getItem('${LEGACY_STORAGE_KEY}')||''))location.replace('${APP_PATH}')}catch(e){}})()`

// Shows the other-language notice if the browser prefers that one (the same rule as src/texts.ts: the first
// entry in the list that is Spanish or English; if there is none, English). It doesn't redirect: the reader
// picks the language.
export const LANGUAGE_HINT_SCRIPT = `(function(){var n=navigator,l=n.languages&&n.languages.length?n.languages:[n.language||''],p='en',i,m;for(i=0;i<l.length;i++){m=/^(es|en)(-|$)/i.exec(String(l[i]).trim());if(m){p=m[1].toLowerCase();break}}if(p!==document.documentElement.lang)document.getElementById('lang-hint').hidden=false})()`

// Where the "Pause animations" choice is remembered (only once it is pressed; unpausing deletes it).
export const MOTION_KEY = 'bm.motion'

// The animations (.anim) only run while in view: out of view they stop (class `off`), to save battery.
// The pairing one (data-restart) starts again from the first step every time it comes into view.
// "Pause animations" (.motion-toggle, a toggle button: aria-pressed) stops them all, in view or not, and the
// choice is remembered on this device. The buttons are hidden in the HTML: they only show when this script
// runs. Without this script they always run; without IntersectionObserver, they run unless paused.
export const MOTION_SCRIPT = `(function(){var K='${MOTION_KEY}',d=document,els=[].slice.call(d.querySelectorAll('.anim')),bs=[].slice.call(d.querySelectorAll('.motion-toggle')),paused=false,seen=[],o=null;try{paused=localStorage.getItem(K)==='paused'}catch(e){}function apply(){els.forEach(function(el){if(paused||(o&&seen.indexOf(el)<0))el.classList.add('off');else el.classList.remove('off')});bs.forEach(function(b){b.setAttribute('aria-pressed',String(paused));b.hidden=false})}if('IntersectionObserver' in window)o=new IntersectionObserver(function(es){es.forEach(function(e){var t=e.target,c=t.classList,i=seen.indexOf(t);if(!e.isIntersecting){if(i>=0)seen.splice(i,1);return c.add('off')}if(i<0)seen.push(t);if(paused)return;if(c.contains('off')&&t.hasAttribute('data-restart')){c.add('reset');void t.offsetWidth;c.remove('reset')}c.remove('off')})},{threshold:0.15});bs.forEach(function(b){b.addEventListener('click',function(){paused=!paused;try{if(paused)localStorage.setItem(K,'paused');else localStorage.removeItem(K)}catch(e){}apply()})});apply();if(o)els.forEach(function(el){o.observe(el)})})()`

// The headline's font file (Fraunces, the latin subset: it covers Spanish and English), preloaded so the
// hero title doesn't wait for the stylesheet to ask for it. A path from the project root: Vite processes
// <link rel="preload" href> like any asset in the HTML, and in the build it becomes the same fingerprinted
// file that style.css's @import produces (a bare package name isn't resolved there).
export const HEADLINE_FONT = '/node_modules/@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2'

export type LandingOptions = {
  // The App Store listing; by default, the one in site.ts. `null`: the app isn't published yet.
  storeUrl?: string | null
}

// The dark room in the illustrations: a cot in the light of a small lamp. `id` tells the gradients apart
// when there are two on the same page.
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

// The illustration's sound bars: silence and, at the end, a stretch of noise (heights in %).
const BARS = [8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 44, 8, 8, 8, 62, 96, 88, 70, 92, 100, 84]

function pill(text: string, extra = '', glyph?: LandingIcon): string {
  return `<span class="pill ${extra}">${glyph ? icon(glyph) : '<span class="dot"></span>'}${escapeHtml(text)}</span>`
}

// Moving sound bars: each with its own height, rhythm and offset, always the same.
function liveBars(n: number): string {
  const bar = (i: number) =>
    `<i style="height:${30 + ((i * 29) % 70)}%;--t:${(0.6 + ((i * 37) % 7) / 10).toFixed(1)}s;--d:-${(((i * 53) % 10) / 10).toFixed(1)}s"></i>`
  return `<span class="bars bars-live">${Array.from({ length: n }, (_, i) => bar(i)).join('')}</span>`
}

// A drawing that looks like a QR code (three corners and scattered modules, always the same). It is
// decoration: it encodes nothing.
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

// The pairing animation: two devices and what happens between them, in four repeating beats
// (src/landing/style.css, "Pairing, animated"). The three steps beside it light up along with their beat.
// Without motion (prefers-reduced-motion), the last one stays: both live.
function flowStage(lang: Lang, label: string, internet: string): string {
  const A = DICTIONARIES[lang]
  const device = (side: 'a' | 'b', glyph: LandingIcon, name: string, layers: string) =>
    `<div class="device device-${side}"><div class="screen">${layers}</div><span class="device-name">${icon(glyph)}${escapeHtml(name)}</span></div>`
  const camera = device(
    'a',
    'camera',
    A['camera button'],
    `<div class="layer a-live"><div class="shot">${scene('flow-a')}<div class="over">${pill(A['camera streaming'], 'pill-rec')}</div></div><div class="mini-actions">${icon('flip')}${icon('moon')}${icon('qr')}</div></div>
<div class="layer a-home"><span class="mini-mode">${icon('eye')}</span><span class="mini-mode mini-mode-accent">${icon('camera')}<i class="tap"></i></span></div>
<div class="layer a-qr">${qrArt()}</div>`,
  )
  const viewer = device(
    'b',
    'eye',
    A['viewer button'],
    `<div class="layer b-live"><div class="shot shot-glow">${scene('flow-b')}<div class="over">${pill(A['viewer live'], 'pill-live')}</div></div>${liveBars(12)}</div>
<div class="layer b-idle"><span class="mark"></span></div>
<div class="layer b-scan"><span class="finder">${qrArt()}<i class="scanline"></i></span><span class="linked">${icon('check')}</span></div>
<div class="layer b-search"><span class="ring">${icon('eye')}</span><span class="search-text">${escapeHtml(A['viewer searching'])}</span></div>`,
  )
  const net = `<div class="lane-net"><span class="node">${icon('globe')}</span><span class="lane-label">${escapeHtml(internet)}</span></div><i class="packet packet-1">${icon('key')}</i><i class="packet packet-2">${icon('key')}</i>`
  const wifi = `<div class="lane-wifi"><span class="wire"><i></i><i></i><i></i></span><span class="lane-label lane-ok">${icon('shield')}${escapeHtml(A['network local'])}</span></div>`
  return `<div class="stage-box"><div class="stage" role="img" aria-label="${escapeHtml(label)}">${camera}${net}${wifi}${viewer}</div></div>`
}

// Each feature's animated demo, at the top of its card. Decoration: the text tells it.
type Demo = 'alarm' | 'sound' | 'night' | 'lan' | 'viewers' | 'dim'
function demo(kind: Demo, lang: Lang): string {
  const A = DICTIONARIES[lang]
  const live = pill(A['viewer live'], 'pill-live')
  const art: Record<Demo, () => string> = {
    alarm: () =>
      `${scene('demo-alarm')}<div class="over">${live}</div><div class="alarm">${icon('no-signal')}<b>${escapeHtml(A['viewer no signal'])}</b></div>`,
    sound: () => `<span class="halo"></span>${liveBars(20)}`,
    night: () => `<span class="night-scene">${scene('demo-night')}</span><div class="over"><span class="pill chip-night">${icon('moon')}${escapeHtml(A['night button'])}</span></div>`,
    lan: () =>
      `<span class="lan-out">${icon('globe')}<i class="lan-cross"></i></span><span class="lan-link"><span class="lan-dev">${icon('camera')}</span><span class="wire"><i></i><i></i></span><span class="lan-dev">${icon('eye')}</span></span><span class="pill pill-ok">${icon('shield')}${escapeHtml(A['network local'])}</span>`,
    viewers: () =>
      `<span class="lan-dev lan-dev-accent">${icon('camera')}</span><span class="wire"><i></i><i></i></span><span class="crowd"><span class="lan-dev">${icon('eye')}</span><span class="lan-dev">${icon('eye')}</span><span class="lan-dev">${icon('eye')}</span></span>`,
    dim: () => `${scene('demo-dim')}<span class="dimmer"></span><div class="over">${pill(A['camera streaming'], 'pill-rec')}</div><i class="tap"></i>`,
  }
  return `<div class="demo demo-${kind}" aria-hidden="true">${art[kind]()}</div>`
}

// The two screens in the hero, drawn with the app's real labels (src/texts).
function heroArt(lang: Lang, label: string): string {
  const A = DICTIONARIES[lang]
  const action = (glyph: LandingIcon, text: string) => `<span class="action">${icon(glyph)}${escapeHtml(text)}</span>`
  const camera = `<div class="phone phone-back"><div class="shot">${scene('camera')}<div class="over">${pill(A['camera streaming'], 'pill-rec')}${pill(fill(A['camera viewers'], { n: 1 }), '', 'eye')}</div></div>
<div class="tray actions">${action('flip', A['action flip'])}${action('moon', A['action night'])}${action('qr', A['action add'])}</div></div>`
  const viewer = `<div class="phone phone-front"><div class="shot shot-glow">${scene('viewer')}<div class="over">${pill(A['viewer live'], 'pill-live')}${pill(A['network local'], 'pill-ok', 'shield')}</div></div>
<div class="tray"><div class="meter"><span class="meter-label">${escapeHtml(A['sound'])}</span><span class="bars">${BARS.map((b) => `<i style="height:${b}%"></i>`).join('')}</span></div>
<div class="night"><span class="night-button">${icon('moon')}${escapeHtml(A['night button'])}</span><span class="slider">${icon('sun')}<i></i></span></div>
<span class="night-state">${escapeHtml(A['night off'])}</span></div></div>`
  return `<div class="hero-art" role="img" aria-label="${escapeHtml(label)}">${camera}${viewer}</div>`
}

export function renderLanding(lang: Lang, { storeUrl = APP_STORE_URL }: LandingOptions = {}): { head: string; body: string } {
  const L = LANDING_TEXTS[lang]
  const t = (key: LandingKey) => escapeHtml(L[key])
  const other: Lang = lang === 'es' ? 'en' : 'es'
  const ids = IDS[lang]
  // Links between pages are relative: the site is served from a subfolder (GitHub Pages).
  const up = lang === 'es' ? '' : '../'
  const app = `${up}${APP_PATH}`
  const otherHref = other === 'en' ? PAGE_PATH.en : `${up}${STAY_QUERY}`
  const url = SITE_URL + PAGE_PATH[lang]
  const available = storeUrl !== null
  const image = `${SITE_URL}og-${lang}.png`

  const structured = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'Nana Baby Monitor',
    url: SITE_URL + APP_PATH,
    description: L['meta description'],
    applicationCategory: 'LifestyleApplication',
    // A web app: it runs in any modern browser; the camera needs Safari 16.4+ on iPhone.
    operatingSystem: 'Any (Safari 16.4+ on iPhone)',
    browserRequirements: 'Safari 16.4+',
    inLanguage: ['es', 'en'],
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
    publisher: { '@type': 'Organization', name: 'Dobra Tech Labs SL', url: SITE_URL },
  }

  const head = `<meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    ${lang === 'es' ? `<script>${REDIRECT_SCRIPT}</script>` : ''}
    <meta name="theme-color" content="#16131d" />
    <meta name="color-scheme" content="dark" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <title>${t('meta title')}</title>
    <meta name="description" content="${t('meta description')}" />
    <link rel="canonical" href="${url}" />
    <link rel="alternate" hreflang="es" href="${SITE_URL}${PAGE_PATH.es}" />
    <link rel="alternate" hreflang="en" href="${SITE_URL}${PAGE_PATH.en}" />
    <link rel="alternate" hreflang="x-default" href="${SITE_URL}${PAGE_PATH.en}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${escapeHtml(DICTIONARIES[lang]['title'])}" />
    <meta property="og:title" content="${t('meta title')}" />
    <meta property="og:description" content="${t('meta description')}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:locale" content="${lang === 'es' ? 'es_ES' : 'en_US'}" />
    <meta property="og:image" content="${image}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${t('og image alt')}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${t('meta title')}" />
    <meta name="twitter:description" content="${t('meta description')}" />
    <meta name="twitter:image" content="${image}" />
    <meta name="twitter:image:alt" content="${t('og image alt')}" />
    <script type="application/ld+json">${JSON.stringify(structured).replace(/</g, '\\u003c')}</script>
    <link rel="preload" as="font" type="font/woff2" href="${HEADLINE_FONT}" crossorigin />
    <link rel="stylesheet" href="/src/landing/style.css" />`

  const step = (n: number, title: LandingKey, text: LandingKey) =>
    `<li class="step step-${n}"><span class="step-n" aria-hidden="true">${n}</span><div><h3>${t(title)}</h3><p>${t(text)}</p></div></li>`

  const feature = (glyph: LandingIcon, title: LandingKey, text: LandingKey, link = '') =>
    `<li class="feature"><span class="feature-icon">${icon(glyph)}</span><h3>${t(title)}</h3><p>${t(text)}</p>${link}</li>`

  // An app feature: on top, its animated demo; below, the icon, the title and the text.
  const animated = (kind: Demo, glyph: LandingIcon, title: LandingKey, text: LandingKey, note?: LandingKey) =>
    `<li class="feature feature-demo anim">${demo(kind, lang)}<h3>${icon(glyph)}<span>${t(title)}</span></h3><p>${t(text)}</p>${note ? `<p class="feature-note">${t(note)}</p>` : ''}</li>`

  // "Pause animations": hidden until MOTION_SCRIPT runs (without it, it couldn't do anything).
  const motionToggle = `<button type="button" class="motion-toggle" aria-pressed="false" hidden>${icon('pause')}${icon('play')}<span>${t('pause animations')}</span></button>`

  const points = (glyph: LandingIcon, keys: LandingKey[]) =>
    `<ul class="points" role="list">${keys.map((key) => `<li>${icon(glyph)}<span>${t(key)}</span></li>`).join('')}</ul>`

  const question = (q: LandingKey, a: LandingKey) =>
    `<details class="question"><summary><span>${t(q)}</span>${icon('chevron')}</summary><p>${t(a)}</p></details>`

  const external = (href: string, text: string, className = '') =>
    `<a${className ? ` class="${className}"` : ''} href="${escapeHtml(href)}" rel="noopener">${text}</a>`

  // The hero's second action: with an App Store listing, the download; without one, the section about it.
  const heroApp = available
    ? external(storeUrl, t('app download'), 'btn')
    : `<a class="btn" href="#${ids.versions}">${t('hero app')}<span class="tag">${t('app tag')}</span></a>`

  const body = `<a class="skip-link" href="#top">${t('skip link')}</a>
    <p class="lang-hint" id="lang-hint" lang="${other}" hidden>${t('other language notice')} <a href="${otherHref}">${t('other language go')}</a></p>
    <script>${LANGUAGE_HINT_SCRIPT}</script>
    <header class="top">
      <a class="logo" href="#top"><span class="mark" aria-hidden="true"></span><span class="logo-text">${escapeHtml(DICTIONARIES[lang]['title'])}</span></a>
      <nav class="nav" aria-label="${t('nav name')}">
        <a href="#${ids.how}">${t('nav how')}</a>
        <a href="#${ids.privacy}">${t('nav privacy')}</a>
        <a href="#${ids.versions}">${t('nav versions')}</a>
      </nav>
      <a class="lang-link" href="${otherHref}" lang="${other}" hreflang="${other}">${t('other language')}</a>
      <a class="btn btn-accent btn-small" href="${app}">${t('nav open')}</a>
    </header>
    <main id="top" tabindex="-1">
      <section class="hero">
        <div class="hero-text">
          <p class="eyebrow">${t('hero eyebrow')}</p>
          <h1>${t('hero title')}</h1>
          <p class="lead">${t('hero text')}</p>
          <div class="cta">
            <a class="btn btn-accent" href="${app}">${t('hero use')}${icon('chevron')}</a>
            ${heroApp}
          </div>
          <p class="hero-note">${t('hero note')}</p>
        </div>
        ${heroArt(lang, L['hero image'])}
      </section>

      <section class="band" id="${ids.how}" aria-labelledby="${ids.how}-title">
        <header class="section-head">
          <h2 id="${ids.how}-title">${t('steps title')}</h2>
          <p>${t('steps text')}</p>
          ${motionToggle}
        </header>
        <div class="flow anim" data-restart>
          ${flowStage(lang, L['flow image'], L['flow internet'])}
          <ol class="steps" role="list">
            ${step(1, 'step 1 title', 'step 1 text')}
            ${step(2, 'step 2 title', 'step 2 text')}
            ${step(3, 'step 3 title', 'step 3 text')}
          </ol>
        </div>
      </section>

      <section class="band" aria-labelledby="features-title">
        <header class="section-head">
          <h2 id="features-title">${t('features title')}</h2>
          <p>${t('features text')}</p>
          ${motionToggle}
        </header>
        <ul class="features" role="list">
          ${animated('alarm', 'no-signal', 'feature alarm title', 'feature alarm text', 'lock warning')}
          ${animated('sound', 'bars', 'feature sound title', 'feature sound text')}
          ${animated('night', 'moon', 'feature night title', 'feature night text')}
          ${animated('lan', 'shield', 'feature network title', 'feature network text')}
          ${animated('viewers', 'eye', 'feature viewers title', 'feature viewers text')}
          ${animated('dim', 'camera', 'feature camera title', 'feature camera text')}
        </ul>
      </section>

      <section class="band band-surface" id="${ids.privacy}" aria-labelledby="${ids.privacy}-title">
        <header class="section-head">
          <h2 id="${ids.privacy}-title">${t('privacy title')}</h2>
          <p>${t('privacy text')}</p>
        </header>
        <ul class="features features-wide" role="list">
          ${feature('no-record', 'privacy nothing title', 'privacy nothing text')}
          ${feature('wifi', 'privacy direct title', 'privacy direct text')}
          ${feature('globe', 'privacy internet title', 'privacy internet text')}
          ${feature('code', 'privacy code title', 'privacy code text', external(REPO_URL, `${t('privacy code link')}${icon('chevron')}`, 'more'))}
        </ul>
      </section>

      <section class="band" id="${ids.versions}" aria-labelledby="${ids.versions}-title">
        <header class="section-head">
          <h2 id="${ids.versions}-title">${t('versions title')}</h2>
          <p>${t('versions text')}</p>
        </header>
        <div class="versions">
          <article class="version version-accent" aria-labelledby="web-title">
            <p class="tag tag-ok">${t('web tag')}</p>
            <h3 id="web-title">${t('web name')}</h3>
            <p>${t('web text')}</p>
            ${points('check', ['web point 1', 'web point 2', 'web point 3', 'web point 4'])}
            <p class="version-note version-warn">${t('lock warning')}</p>
            <a class="btn btn-accent" href="${app}">${t('web open')}${icon('chevron')}</a>
          </article>
          <article class="version" aria-labelledby="native-title">
            <p class="tag${available ? ' tag-ok' : ''}">${t(available ? 'app tag available' : 'app tag')}</p>
            <h3 id="native-title">${t('app name')}</h3>
            <p>${t('app text')}</p>
            ${points('dot', ['app point 1', 'app point 2', 'app point 3', 'app point 4'])}
            <p class="version-note">${available ? '' : `${t('app note')} `}${t('app separate')}</p>
            ${available ? external(storeUrl, t('app download'), 'btn btn-accent') : external(REPO_URL, `${t('app follow')}${icon('chevron')}`, 'btn')}
          </article>
          <article class="version version-later" aria-labelledby="android-title">
            <p class="tag tag-later">${t('android tag')}</p>
            <h3 id="android-title">${t('android name')}</h3>
            <p>${t('android text')}</p>
            ${points('dot', ['android point 1', 'android point 2', 'android point 3'])}
            <p class="version-note">${t('android note')}</p>
          </article>
        </div>
      </section>

      <section class="band band-split" aria-labelledby="needs-title">
        <div>
          <h2 id="needs-title">${t('requirements title')}</h2>
          ${points('check', ['requirement 1', 'requirement 2', 'requirement 3', 'requirement 4'])}
        </div>
        <div>
          <h2 id="faq-title">${t('faq title')}</h2>
          <div class="questions" role="group" aria-labelledby="faq-title">
            ${question('question away', 'answer away')}
            ${question('question recording', 'answer recording')}
            ${question('question internet', 'answer internet')}
            ${question('question dropout', 'answer dropout')}
            ${question('question price', 'answer price')}
            ${question('question date', available ? 'answer date available' : 'answer date')}
            ${question('question android', 'answer android')}
            ${question('question supervision', 'answer supervision')}
          </div>
        </div>
      </section>

      <section class="band closing" aria-labelledby="closing-title">
        <span class="mark mark-big" aria-hidden="true"></span>
        <h2 id="closing-title">${t('closing title')}</h2>
        <p>${t('closing text')}</p>
        <a class="btn btn-accent" href="${app}">${t('hero use')}${icon('chevron')}</a>
      </section>
    </main>
    <footer class="foot">
      <p class="foot-note">${escapeHtml(DICTIONARIES[lang]['aid notice'])}</p>
      <p class="foot-links">
        <span>${t('footer rights')}</span>
        ${external(REPO_URL, t('footer code'))}
        ${external(`${REPO_URL}/blob/main/LICENSE.md`, t('footer license'))}
        <a href="${up}${IOS_PRIVACY_PATH[lang]}">${t('footer privacy')}</a>
        <a href="mailto:${CONTACT_EMAIL}">${t('footer contact')}</a>
        <a href="${otherHref}" lang="${other}" hreflang="${other}">${t('other language')}</a>
      </p>
    </footer>
    <script>${MOTION_SCRIPT}</script>`

  return { head, body }
}

// A landing page's language from its path within the site ("/index.html", "/en/index.html");
// `null` if the path isn't one (the web version, in app/).
export function landingLanguage(path: string): Lang | null {
  const clean = path.replace(/^\/+/, '')
  for (const lang of Object.keys(PAGE_PATH) as Lang[]) if (clean === `${PAGE_PATH[lang]}index.html`) return lang
  return null
}
