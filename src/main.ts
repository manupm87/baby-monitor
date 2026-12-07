// First of all: what Safari on iOS 16.4–17.3 is missing for Trystero to work.
import './polyfills'
// Fonts bundled with the site (nothing is loaded from elsewhere): Fraunces for headings, Figtree for the rest.
import '@fontsource-variable/fraunces'
import '@fontsource-variable/figtree'
import './style.css'
import { mountCamera } from './camera/screen'
import { codeFromHash, modeFromHash, resolveCode } from './house'
import type { ScreenName } from './screen'
import { mountSetup } from './setup/screen'
import { LANG, T } from './texts'
import { mountViewer } from './viewer/screen'

// The language chosen on load (texts.ts), for the document too: screen readers. The tab title goes with
// each screen (show()).
document.documentElement.lang = LANG

// localStorage can throw (Safari private mode, blocked storage): then the code from the fragment, if
// any, is used, and lives only in memory for this session.
function initialCode(hash: string): string | null {
  try {
    return resolveCode(hash, localStorage)
  } catch {
    return codeFromHash(hash)
  }
}

const root = document.getElementById('app')!
const hash = location.hash
let code = initialCode(hash)
// The QR link (#house=…&mode=view, or the legacy #casa=…&modo=ver) opens the viewer directly. Only with
// a valid code in the link itself: an invalid code is ignored as always, whatever `mode` says.
const startOn: ScreenName = codeFromHash(hash) && modeFromHash(hash) === 'view' ? 'viewer' : 'setup'
// The code must not stay in the address bar or in the history.
history.replaceState(null, '', location.pathname)

let unmount = () => {}

// The tab title for each screen: the app's name, after the screen's on the camera and the viewer.
const TITLES: Record<ScreenName, string> = {
  setup: T['title'],
  camera: `${T['camera button']} · ${T['title']}`,
  viewer: `${T['viewer button']} · ${T['title']}`,
}

// `firstRun` only when "Camera" has just created the code on this device.
function show(to: ScreenName, firstRun = false): void {
  unmount()
  const current = code
  let shown: ScreenName = 'setup'
  if (to === 'setup' || !current) unmount = mountSetup(root, { code: current, go, firstCamera, firstViewer, forget })
  else {
    shown = to
    unmount = to === 'camera' ? mountCamera(root, { code: current, go, firstRun }) : mountViewer(root, { code: current, go })
  }
  document.title = TITLES[shown]
  // A screen reader starts reading the new screen from its heading, and the keyboard from the top of it.
  // Not if something already took the focus while mounting (a sheet that opens by itself).
  const active = document.activeElement
  if (!active || active === document.body) root.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true })
}

function go(to: ScreenName): void {
  show(to)
}

function firstCamera(fresh: string): void {
  code = fresh
  show('camera', true)
}

function firstViewer(pasted: string): void {
  code = pasted
  show('viewer')
}

function forget(): void {
  code = null
  show('setup')
}

show(startOn)
