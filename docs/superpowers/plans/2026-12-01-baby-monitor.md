# Baby Monitor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A static website with which one iPhone acts as a baby camera and the rest of the devices at home see and hear it, with video and audio travelling only over the Wi-Fi.

**Architecture:** A page with three screens (home, camera, viewer). The devices find each other with Trystero over Nostr relays, encrypting the handshake with a "house code"; the media goes over direct WebRTC with `iceServers: []`. The logic that decides whether there is a signal (heartbeats, capture watchdog, noise level) lives in pure modules with an injected clock, separate from the DOM and from WebRTC.

**Tech Stack:** Vite 8, TypeScript, no framework. `trystero@0.27.0` (pinned exactly) and `qrcode-generator@^2.0.4`, bundled. Vitest 5 for unit tests, `@playwright/test` for an end-to-end smoke test. GitHub Pages with GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-01-baby-monitor-design.md`

## Global Constraints

- Media over the local network only: `rtcConfig.iceServers` is always `[]`. Never use `turnConfig` (it adds STUN by default).
- Nothing is loaded at runtime from third parties: no CDNs, no fonts, no analytics. The only outgoing connections are GitHub Pages and Trystero's Nostr relays.
- The house code only travels in the URL fragment (`#house=…`), never in the query. After reading it, it is removed from the address bar with `history.replaceState`.
- Trystero's `appId` is `bm-house-v1`: no names or personal data.
- Minimum target: Safari on iOS 16.4. `build.target: 'safari16'`. It must also work in desktop Chrome and Firefox.
- Interface in Spanish, with the exact texts from the "Texts" table.
- No UI framework. Each screen is a function `mount(root, deps)` that returns `unmount()`.
- No automatic restart of playback with sound without a prior user tap (iOS blocks it).
- Trystero 0.27 API (checked against its types): `joinRoom(config, roomId)`, `room.onPeerJoin(({peerId}) => …)`, `room.onPeerLeave(({peerId}) => …)`, `room.onPeerStream((stream, {peerId}) => …)`, `room.addStream(stream, {target})`, `room.replaceTrack(old, new)`, `room.makeAction<T>(ns)` → `{send(data, {target}), onMessage((data, {peerId}) => …)}`, `room.onError(({code, message}) => …)`, `room.getPeers()` → `Record<peerId, {connection: RTCPeerConnection | null}>`, `room.leave()`. Before Task 2, read `https://github.com/dmotz/trystero/blob/main/docs/media.md` to confirm whether `target` expects `peerId` or `userId`; this plan assumes `peerId`.

## Texts

The interface was in Spanish at the time; the texts below are given in English translation.

| Key | Text |
|---|---|
| title | Baby monitor |
| home no code | This device doesn't know your house yet. |
| create button | Create house here (camera phone) |
| home help | Is there already a camera? Scan its QR code with this device. |
| home buttons | Camera · Viewer · Add device (QR) · Forget this house |
| camera status | Recording · {n} watching |
| camera duplicate | There is already another camera in this house |
| no wake lock | This browser can't keep the screen on. Turn off Auto-Lock in Settings. |
| viewer start | Tap to view |
| viewer searching | Looking for the camera… |
| viewer live | Live |
| viewer no signal | NO SIGNAL |
| reason `no-beat` | The camera isn't responding |
| reason `camera-stopped` | The camera has stopped recording |
| reason `camera-left` | The camera has disconnected |
| alarm button | Silence alarm |
| long search | I can't find the camera. Check that the camera phone is on with the web page open, that there is internet and that you're both on the same Wi-Fi (guest networks won't work). |
| `NotAllowedError` | Camera or mic permission denied. Turn it on in Settings > Safari > Camera and Microphone and reload. |
| `NotFoundError` | I can't find a camera or microphone on this device. |
| `NotReadableError` | Another app is using the camera. Close it and reload. |
| other capture error | I can't open the camera: {name} |
| `peer-connect-failed` | I can't connect directly to the other device. Are you on the same Wi-Fi? Guest networks won't work. |
| `relay-failed` | No connection to the relays. Check the internet. |
| `decrypt-failed` | The house code doesn't match. Scan the QR code again. |

## Review Focus

Conditions the spec implies and that are most likely to bite in real use. Each one has its test in the task indicated.

1. **The camera iPhone locks or goes to the background and stops sending heartbeats.** An alarm on the viewers within 8 s is expected. → Task 6, `no heartbeats for 8 s`.
2. **A viewer opens the web page with no stored code (first visit without a QR code).** The home screen with the scanning help is expected, not a new room or a blank page. → Task 1 (`resolveCode` returns `null`) and Task 3 (smoke test).
3. **Camera permission denied or camera busy.** A message in Spanish saying how to fix it is expected, not a black screen. → Task 3, `captureErrorMessage`.
4. **No route between devices (guest Wi-Fi, no internet).** After 30 s of searching, the "long search" text is expected, without an alarm. → Task 6, `long search`.
5. **A second device enters Camera mode in the same house.** The viewers are expected to stay with the first camera, and both cameras to warn. → Task 6, `ignores a second camera`, and Task 5.

## File structure

```
index.html                 #app container, no external scripts
vite.config.ts             base './', target safari16
src/main.ts                startup: resolves the code, switches screens
src/house.ts               house code: generate, validate, read from the fragment, store
src/link.ts                Trystero wrapper: LAN-only room, roles, heartbeats
src/diag.ts                summary of the selected ICE route
src/texts.ts               the texts from the table
src/style.css
src/setup/screen.ts        home: create house, choose mode, QR
src/camera/capture.ts      getUserMedia and error messages
src/camera/watchdog.ts     stalled capture detector (pure)
src/camera/wakelock.ts     keep the screen on
src/camera/screen.ts       Camera mode screen
src/viewer/monitor.ts      signal state machine (pure)
src/viewer/alarm.ts        alarm sound
src/viewer/meter.ts        noise level
src/viewer/screen.ts       Viewer mode screen
tests/*.test.ts            unit (Vitest, node environment)
e2e/smoke.spec.ts          two Chromium pages with a fake camera
.github/workflows/pages.yml
README.md
```

---

### Task 1: Project and house code

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `.gitignore`, `index.html`, `src/main.ts` (only imports the CSS), `src/style.css` (empty), `src/house.ts`
- Test: `tests/house.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const CODE_LENGTH = 20
  export const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'   // no i, l, o, 0, 1
  export function generateCode(): string
  export function isValidCode(s: unknown): s is string
  export function codeFromHash(hash: string): string | null        // accepts '#house=<code>'
  export function shareUrl(pageUrl: string, code: string): string  // drops any previous query and fragment, adds '#house=<code>'
  export type CodeStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  export const STORAGE_KEY = 'bm.house'
  export function resolveCode(hash: string, store: CodeStore): string | null
  export function saveCode(store: CodeStore, code: string): void
  export function forgetCode(store: CodeStore): void
  ```

- [ ] **Step 1: Create the project by hand** (no interactive wizards). `package.json` with `"type": "module"`, dependencies `trystero` at exactly `0.27.0` and `qrcode-generator@^2.0.4`; devDependencies `vite@^8`, `typescript`, `vitest@^5`. Scripts: `dev` = `vite`, `build` = `tsc --noEmit && vite build`, `preview` = `vite preview --port 4173 --strictPort`, `test` = `vitest run`. `vite.config.ts`: `base: './'`, `build.target: 'safari16'`. Strict `tsconfig.json`, `moduleResolution: 'bundler'`, `lib: ['ES2022','DOM','DOM.Iterable']`. `.gitignore`: `node_modules`, `dist`, `test-results`, `playwright-report`. `index.html` with `lang="es"`, `<title>Monitor de bebé</title>`, viewport `width=device-width, initial-scale=1, viewport-fit=cover`, `<div id="app">` and the `src/main.ts` module.

- [ ] **Step 2: Write the failing tests** in `tests/house.test.ts`

```ts
const mem = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init))
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}
const A = 'abcdefghjkmnpqrstuvw', B = 'xyz23456789abcdefghj'   // two valid 20-character codes

test('generateCode: 20 characters from the alphabet, different each time', () => {
  const a = generateCode(), b = generateCode()
  expect(a).toHaveLength(20)
  expect([...a].every(c => CODE_ALPHABET.includes(c))).toBe(true)
  expect(a).not.toBe(b)
})
test('isValidCode rejects wrong length, uppercase and ambiguous characters', () => {
  expect(isValidCode(A)).toBe(true)
  expect(isValidCode(A.slice(1))).toBe(false)
  expect(isValidCode(A.toUpperCase())).toBe(false)
  expect(isValidCode('l'.repeat(20))).toBe(false)
  expect(isValidCode(null)).toBe(false)
})
test('codeFromHash', () => {
  expect(codeFromHash(`#house=${A}`)).toBe(A)
  expect(codeFromHash('')).toBeNull()
  expect(codeFromHash('#house=<script>alert(1)</script>')).toBeNull()
  expect(codeFromHash(`#other=${A}`)).toBeNull()
})
test('shareUrl uses the fragment and drops any previous query and fragment', () => {
  expect(shareUrl('https://x.github.io/baby-monitor/?a=1#old', A)).toBe(`https://x.github.io/baby-monitor/#house=${A}`)
})
test('resolveCode: with no fragment and nothing stored returns null', () => {
  expect(resolveCode('', mem())).toBeNull()
})
test('resolveCode: a valid fragment wins and is stored', () => {
  const s = mem({ [STORAGE_KEY]: B })
  expect(resolveCode(`#house=${A}`, s)).toBe(A)
  expect(s.getItem(STORAGE_KEY)).toBe(A)
})
test('resolveCode: an invalid fragment does not overwrite the stored code', () => {
  const s = mem({ [STORAGE_KEY]: B })
  expect(resolveCode('#house=nope', s)).toBe(B)
  expect(s.getItem(STORAGE_KEY)).toBe(B)
})
test('resolveCode: a corrupt stored value is treated as missing', () => {
  expect(resolveCode('', mem({ [STORAGE_KEY]: 'x' }))).toBeNull()
})
test('forgetCode deletes', () => {
  const s = mem({ [STORAGE_KEY]: A }); forgetCode(s)
  expect(resolveCode('', s)).toBeNull()
})
```

- [ ] **Step 3: Run and see them fail.** Run: `npm install` and `npm test`. Expected: FAIL, `house.ts` exports nothing.

- [ ] **Step 4: Implement `src/house.ts`** with the signatures above. `generateCode` uses `crypto.getRandomValues` with rejection sampling (discard bytes ≥ 248, then `byte % 31`) so that the distribution is uniform.

- [ ] **Step 5: Run.** Run: `npm test` and `npm run build`. Expected: PASS, and `dist/` generated with no type errors.

- [ ] **Step 6: Commit.** `git add -A && git commit -m "Scaffold project and house code"`

---

### Task 2: Link between devices (LAN only)

**Files:**
- Create: `src/link.ts`
- Test: `tests/link.test.ts`

**Interfaces:**
- Consumes: `joinRoom` from `trystero`.
- Produces:
  ```ts
  export type Role = 'camera' | 'viewer'
  export type Beat = { captureOk: boolean; viewers: number }
  export const APP_ID = 'bm-house-v1'
  export const RTC_CONFIG: RTCConfiguration = { iceServers: [] }
  export interface Link {
    onPeer(h: (peerId: string, role: Role) => void): void       // after receiving its hello
    onPeerGone(h: (peerId: string) => void): void
    onStream(h: (stream: MediaStream, peerId: string) => void): void
    onBeat(h: (beat: Beat, peerId: string) => void): void
    onError(h: (code: string) => void): void
    sendStream(stream: MediaStream, peerId: string): Promise<void>
    replaceTrack(oldTrack: MediaStreamTrack, newTrack: MediaStreamTrack): Promise<void>
    sendBeat(beat: Beat): void                                   // to everyone
    connections(): RTCPeerConnection[]
    leave(): Promise<void>
  }
  export function joinHouse(code: string, role: Role, join?: typeof joinRoom): Link
  ```

- [ ] **Step 1: Write the failing tests** in `tests/link.test.ts`. They use a fake room written by hand in the file itself: it records the configuration and `roomId` received, keeps the handlers for `onPeerJoin`, `onPeerLeave`, `onPeerStream`, `onError`, and for each `makeAction(ns)` keeps the sends `{ns, data, target}` and allows delivering an incoming message with `deliver(ns, data, peerId)`.

  Tests and their assertions:
  - `joins without ICE servers`: `config.appId === 'bm-house-v1'`, `config.password === code`, `roomId === code`, `config.rtcConfig` is `{ iceServers: [] }` (with `toEqual`), and `'turnConfig' in config` is `false`.
  - `greets each joining peer with its role`: after `onPeerJoin({peerId: 'p1'})`, the sends contain `{ns: 'hello', data: {role: 'camera'}, target: 'p1'}`.
  - `onPeer fires with the role from the received hello`: `deliver('hello', {role: 'viewer'}, 'p1')` → the handler receives `('p1', 'viewer')`. A hello with an unknown role (`{role: 'x'}`) fires nothing.
  - `sendStream targets only that peer`: calls `room.addStream(stream, {target: 'p1'})`.
  - `heartbeats arrive with the peer that sent them`: `deliver('beat', {captureOk: true, viewers: 2}, 'cam')` → `onBeat` receives that object and `'cam'`. A heartbeat with an invalid shape (`{captureOk: 'yes'}`) is discarded.
  - `onError delivers the code`: `room.onError` with `{code: 'peer-connect-failed'}` → the handler receives `'peer-connect-failed'`.
  - `connections omits peers without a connection`: with `getPeers()` = `{a: {connection: pcA}, b: {connection: null}}` returns `[pcA]`.

- [ ] **Step 2: Run and see them fail.** Run: `npm test -- link`. Expected: FAIL, `joinHouse` doesn't exist.

- [ ] **Step 3: Implement `joinHouse`** in `src/link.ts`. Trystero actions: `'hello'` (hello, `{role}`) and `'beat'` (heartbeat, `Beat`). `relayConfig` is left at its default (5 relays at once). Everything that comes in through an action is validated before it is delivered.

- [ ] **Step 4: Run.** Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Commit.** `git commit -am "Add LAN-only room link"` (adding the new files).

---

### Task 3: Minimal screens and smoke test

The goal is the spec's minimal connection test: create a house, QR code, a camera that sends, a viewer that sees, and a diagnostic line with the selected route.

**Files:**
- Create: `src/texts.ts`, `src/diag.ts`, `src/camera/capture.ts`, `src/setup/screen.ts`, `src/camera/screen.ts`, `src/viewer/screen.ts`, `e2e/smoke.spec.ts`, `playwright.config.ts`
- Modify: `src/main.ts`, `src/style.css`, `package.json` (devDependency `@playwright/test`, script `test:e2e` = `playwright test --trace off`)
- Test: `tests/capture.test.ts`, `tests/diag.test.ts`, `e2e/smoke.spec.ts`

**Interfaces:**
- Consumes: everything from Tasks 1 and 2.
- Produces:
  ```ts
  // src/texts.ts
  export const T: Record<string, string>            // keys and texts from the "Texts" table
  // src/camera/capture.ts
  export type Facing = 'environment' | 'user'
  export function captureConstraints(facing: Facing): MediaStreamConstraints
  export function startCapture(facing: Facing): Promise<MediaStream>
  export function captureErrorMessage(err: unknown): string
  // src/diag.ts
  export type Route = { local: string; remote: string; lanOnly: boolean }
  export function summarizeStats(reports: Iterable<Record<string, unknown>>): Route | null
  export function describeRoute(pc: RTCPeerConnection): Promise<Route | null>
  // screens
  export type Screen = (root: HTMLElement, deps: { code: string; go(to: 'setup' | 'camera' | 'viewer'): void }) => () => void
  ```
  The home screen also receives `code: string | null` and `setCode(code: string | null)`.

- [ ] **Step 1: Write the failing unit tests.**

```ts
// tests/capture.test.ts
test('capture asks for the back camera, 720p at 15 fps and audio without noise suppression', () => {
  expect(captureConstraints('environment')).toEqual({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 15 } },
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
  })
})
test('captureErrorMessage translates the known errors', () => {
  const e = (name: string) => Object.assign(new Error('x'), { name })
  expect(captureErrorMessage(e('NotAllowedError'))).toBe(T.NotAllowedError)
  expect(captureErrorMessage(e('NotFoundError'))).toBe(T.NotFoundError)
  expect(captureErrorMessage(e('NotReadableError'))).toBe(T.NotReadableError)
  expect(captureErrorMessage(e('OverconstrainedError'))).toBe("I can't open the camera: OverconstrainedError")
  expect(captureErrorMessage('boom')).toBe("I can't open the camera: unknown")
})

// tests/diag.test.ts
const pair = (l: string, r: string) => [
  { type: 'transport', selectedCandidatePairId: 'P' },
  { type: 'candidate-pair', id: 'P', localCandidateId: 'L', remoteCandidateId: 'R' },
  { type: 'local-candidate', id: 'L', candidateType: l },
  { type: 'remote-candidate', id: 'R', candidateType: r },
]
test('a host/prflx route is LAN only', () => {
  expect(summarizeStats(pair('host', 'prflx'))).toEqual({ local: 'host', remote: 'prflx', lanOnly: true })
})
test('srflx or relay is not LAN only', () => {
  expect(summarizeStats(pair('srflx', 'host'))!.lanOnly).toBe(false)
  expect(summarizeStats(pair('host', 'relay'))!.lanOnly).toBe(false)
})
test('with no selected pair returns null', () => { expect(summarizeStats([])).toBeNull() })
```

  In Safari the `transport` report doesn't always exist: if it is missing, `summarizeStats` uses the `candidate-pair` with `nominated: true` and `state: 'succeeded'`. Add that fourth test.

- [ ] **Step 2: Run and see them fail.** Run: `npm test`. Expected: FAIL in `capture` and `diag`.

- [ ] **Step 3: Implement** `texts.ts`, `capture.ts` and `diag.ts`. Run: `npm test`. Expected: PASS.

- [ ] **Step 4: Write the failing smoke test** in `e2e/smoke.spec.ts`. `playwright.config.ts`: `webServer` = `npm run build && npm run preview` on `http://localhost:4173`, Chromium with `launchOptions.args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']`, `timeout: 90_000`.

  - `with no code shows the scanning help`: open `/` → the text `T['home help']` and the button `T['create button']` are visible; the "Camera" and "Viewer" buttons don't exist.
  - `the fragment is stored and removed from the address bar`: open `/#house=abcdefghjkmnpqrstuvw` → `page.url()` no longer contains `house=`, and after reloading "Camera" and "Viewer" are still visible.
  - `a viewer sees the camera`: two contexts with the same code. In A tap "Camera"; in B tap "Viewer" and then "Tap to view". Wait up to 60 s for `document.querySelector('video').videoWidth > 0` in B, and for B's diagnostic line to contain `LAN only`. If after 60 s there is no connection, the failure message must include the last state B shows, to tell "relays unreachable from this machine" apart from an app failure.

- [ ] **Step 5: Run and see it fail.** Run: `npm run test:e2e`. Expected: FAIL (screens not implemented). If the browser is missing, `npx playwright install chromium`.

- [ ] **Step 6: Implement the screens.**
  - `main.ts`: `resolveCode(location.hash, localStorage)`, then `history.replaceState(null, '', location.pathname)`; mounts home; `go()` unmounts the current screen and mounts the next one.
  - Home: with no code, the "home no code" and "home help" texts and the "Create house here" button (`generateCode` + `saveCode`). With a code, buttons "Camera", "Viewer", "Add device (QR)" (draws `shareUrl(location.href, code)` as a QR code on a `<canvas>` with `qrcode-generator`, error correction `M`) and "Forget this house" (asks for confirmation).
  - Camera: `startCapture('environment')`, preview in `<video muted playsinline autoplay>`, `joinHouse(code, 'camera')`, and on each `onPeer(id, 'viewer')` → `sendStream(stream, id)`. Shows "Recording · {n} watching". A capture error shows `captureErrorMessage`. On unmount: stop the tracks and `leave()`.
  - Viewer: a "Tap to view" button; when tapped, `joinHouse(code, 'viewer')` and "Looking for the camera…"; on `onStream`, assign it to `<video playsinline autoplay>` and show "Live". A diagnostic line every 3 s with `describeRoute`: `Route: {local} → {remote} · LAN only`, or `· NOT LAN only!` in red if `lanOnly` is false. Link errors show their text from the table.
  - `style.css`: black background, light text, buttons at least 56 px tall, respects `env(safe-area-inset-*)`.

- [ ] **Step 7: Run everything.** Run: `npm test && npm run test:e2e`. Expected: PASS. If the third smoke test fails because the relays are unreachable, note it in the task report with the state shown; the test is not relaxed.

- [ ] **Step 8: Commit.** `git add -A && git commit -m "Add setup, camera and viewer screens with smoke test"`

---

### Task 4: Publish and test with two iPhones

**Files:**
- Create: `.github/workflows/pages.yml`, `README.md`

- [ ] **Step 1: Write the deployment workflow.** On `push` to `main`: `actions/checkout`, `actions/setup-node` with Node 24 and npm cache, `npm ci`, `npm test`, `npm run build`, `actions/configure-pages`, `actions/upload-pages-artifact` with `dist`, `actions/deploy-pages`. Permissions `pages: write`, `id-token: write`, `contents: read`. The smoke test doesn't run in CI (it depends on public relays).

- [ ] **Step 2: Write `README.md`** in Spanish: what it is, how to use it (create a house on the camera phone, scan the QR code with the others), requirements (same Wi-Fi, no guest network, camera iPhone plugged in and with the web page in the foreground, viewers in Safari and not as a Home Screen app), what travels over the internet (only the encrypted handshake) and what doesn't, and the disclaimer that it is not a certified safety device. Include the "Test with two iPhones" section from step 4.

- [ ] **Step 3: STOP and ask Manu for confirmation before publishing.** Publishing creates a public repository `manupm87/baby-monitor` and a public website at `https://manupm87.github.io/baby-monitor/`. Only with his yes: `gh repo create manupm87/baby-monitor --public --source . --push`, enable Pages with GitHub Actions as the source (`gh api -X POST repos/manupm87/baby-monitor/pages -f build_type=workflow`), and wait for the workflow to finish green (`gh run watch`).

- [ ] **Step 4: Test with two iPhones (Manu does it).** Checklist to hand him:
  1. iPhone A, in Safari: open the web page → "Create house here" → "Camera" → allow camera and mic.
  2. On A: "Add device (QR)". With iPhone B's camera, scan and open in Safari.
  3. On B: "Viewer" → "Tap to view". Does the video appear? How long does it take? Can you hear it?
  4. What does the "Route" line say on B?
  5. Lock B: does the audio keep playing?
  6. With mobile data off and only Wi-Fi on both: is it still the same?

- [ ] **Step 5: Decide based on the result.** If B connects: continue with Task 5. If B doesn't connect (risk 3 in the spec): apply plan B before continuing. In `viewer/screen.ts`, after "Tap to view", call `getUserMedia({audio: true})`, stop the tracks immediately and never send them; explain on screen that the permission is only used to find each other on the Wi-Fi. Publish again and repeat step 4.

- [ ] **Step 6: Commit** whatever has changed.

---

### Task 5: A camera that lasts all night

**Files:**
- Create: `src/camera/watchdog.ts`, `src/camera/wakelock.ts`
- Modify: `src/camera/screen.ts`, `src/style.css`
- Test: `tests/watchdog.test.ts`, `tests/wakelock.test.ts`

**Interfaces:**
- Consumes: `Link.sendBeat`, `Link.replaceTrack`, `Link.onPeer`, `startCapture`.
- Produces:
  ```ts
  // src/camera/watchdog.ts
  export const STALL_MS = 5000
  export class CaptureWatchdog {
    constructor(now: () => number)
    frame(mediaTime: number): void     // called every second with the preview's video.currentTime
    trackEnded(): void
    restarted(): void                  // after a new getUserMedia
    get ok(): boolean
  }
  // src/camera/wakelock.ts
  export type WakeDeps = { request: (() => Promise<{ release(): Promise<void> }>) | null; isVisible: () => boolean }
  export class WakeKeeper {
    constructor(deps: WakeDeps)
    get supported(): boolean
    acquire(): Promise<boolean>        // false if unsupported or if it fails
    onVisibilityChange(): Promise<void>  // requests it again on returning to the foreground
    release(): Promise<void>
  }
  // src/camera/screen.ts
  export const BEAT_INTERVAL_MS = 2000
  export const DIM_AFTER_MS = 10000
  ```

- [ ] **Step 1: Write the failing tests.**

```ts
// tests/watchdog.test.ts
let t = 0; const now = () => t
beforeEach(() => { t = 0 })
test('ok while the video time advances', () => {
  const w = new CaptureWatchdog(now)
  w.frame(0.0); t = 1000; w.frame(0.9); t = 6000; w.frame(5.8)
  expect(w.ok).toBe(true)
})
test('stalled if the video time does not advance for 5 s', () => {
  const w = new CaptureWatchdog(now)
  w.frame(3.0); t = 4999; w.frame(3.0); expect(w.ok).toBe(true)
  t = 5000; w.frame(3.0); expect(w.ok).toBe(false)
})
test('recovers when it advances again', () => {
  const w = new CaptureWatchdog(now)
  w.frame(3.0); t = 6000; w.frame(3.0); expect(w.ok).toBe(false)
  t = 7000; w.frame(3.5); expect(w.ok).toBe(true)
})
test('an ended track is stalled until restarted()', () => {
  const w = new CaptureWatchdog(now)
  w.frame(1); w.trackEnded(); expect(w.ok).toBe(false)
  t = 100; w.frame(2); expect(w.ok).toBe(false)
  w.restarted(); t = 200; w.frame(0.1); expect(w.ok).toBe(true)
})
test('freshly created, with no frames, is still ok for 5 s', () => {
  const w = new CaptureWatchdog(now)
  t = 4999; expect(w.ok).toBe(true); t = 5000; expect(w.ok).toBe(false)
})
```

  `tests/wakelock.test.ts`: `unsupported: supported is false and acquire returns false` (`request: null`); `acquire requests the lock once`; `on returning to the foreground it requests it again` (two calls to `request` after `acquire()` + `onVisibilityChange()` with `isVisible` true); `in the background it does not request it`; `if request rejects, acquire returns false and does not throw`.

- [ ] **Step 2: Run and see them fail.** Run: `npm test`. Expected: FAIL.

- [ ] **Step 3: Implement `CaptureWatchdog` and `WakeKeeper`.** Run: `npm test`. Expected: PASS.

- [ ] **Step 4: Integrate into `camera/screen.ts`.**
  - `WakeKeeper` with `navigator.wakeLock?.request('screen')`; listens to `visibilitychange`. If `supported` is false or `acquire()` returns false, it shows the "no wake lock" text.
  - Every second: `watchdog.frame(preview.currentTime)`. The tracks call `trackEnded()` on their `ended` event.
  - If `watchdog.ok` is false: at most every 5 s, `startCapture` again; if it works, `link.replaceTrack` for each track, preview to the new stream, `watchdog.restarted()`.
  - Every `BEAT_INTERVAL_MS`: `link.sendBeat({ captureOk: watchdog.ok, viewers })`.
  - `viewers` counts the peers with the `viewer` role that are present. A peer with the `camera` role shows "There is already another camera in this house" for as long as it is present.
  - Dimming: after `DIM_AFTER_MS` without being touched, a full-screen black layer with the status in a very faint grey (opacity 0.15), which changes position every minute so as not to mark the screen. A tap removes it for another 10 s. The preview keeps playing underneath (it is needed for `currentTime`).
  - A "Switch camera" button (toggles `environment`/`user` with `replaceTrack`).

- [ ] **Step 5: Run everything.** Run: `npm test && npm run test:e2e`. Expected: PASS.

- [ ] **Step 6: Commit.** `git add -A && git commit -m "Keep camera alive: wake lock, capture watchdog, beats, dimmed screen"`

---

### Task 6: Disconnection warning

**Files:**
- Create: `src/viewer/monitor.ts`, `src/viewer/alarm.ts`
- Modify: `src/viewer/screen.ts`, `src/style.css`
- Test: `tests/monitor.test.ts`

**Interfaces:**
- Consumes: `Link.onPeer`, `onPeerGone`, `onStream`, `onBeat`; `Beat`.
- Produces:
  ```ts
  // src/viewer/monitor.ts
  export const BEAT_TIMEOUT_MS = 8000
  export const SEARCH_TIMEOUT_MS = 30000
  export type SignalState = 'searching' | 'live' | 'no-signal'
  export type LostReason = 'no-beat' | 'camera-stopped' | 'camera-left'
  export class SignalMonitor {
    constructor(now: () => number)
    cameraJoined(peerId: string): void
    peerLeft(peerId: string): void
    streamArrived(peerId: string): boolean      // false if it doesn't come from the chosen camera
    beat(peerId: string, beat: { captureOk: boolean }): void
    tick(): void                                 // every second
    get state(): SignalState
    get reason(): LostReason | null              // only in 'no-signal'
    get cameraId(): string | null
    get searchingTooLong(): boolean              // 'searching' for 30 s or more
    onChange(h: (state: SignalState, reason: LostReason | null) => void): void
  }
  // src/viewer/alarm.ts
  export function createAlarm(ctx: AudioContext): { start(): void; stop(): void; readonly sounding: boolean }
  ```

  Rules: it starts in `searching`. It goes to `live` when there is a chosen camera, its stream has arrived and its last heartbeat has `captureOk: true` and is less than 8 s old. From `live` it goes to `no-signal` on a heartbeat missing for 8 s (`no-beat`), a heartbeat with `captureOk: false` (`camera-stopped`) or the camera leaving (`camera-left`). From `no-signal` it goes back to `live` when the condition holds again; after `camera-left` a new camera and a new stream are needed. `searching` never goes to `no-signal`. The chosen camera is the first one to greet; the others are ignored while the chosen one is still present.

- [ ] **Step 1: Write the failing tests** in `tests/monitor.test.ts`, with an injected clock `t`. Helper `live(m)`: `m.cameraJoined('cam'); m.streamArrived('cam'); m.beat('cam', {captureOk: true}); m.tick()`.

  - `starts searching`: `state === 'searching'`, `reason === null`.
  - `live with camera, stream and heartbeat`: after `live(m)`, `state === 'live'`.
  - `no stream, no live`: camera and heartbeat without `streamArrived` → `'searching'`.
  - `no heartbeats for 8 s`: `live(m)`; `t = 7999; m.tick()` → `'live'`; `t = 8000; m.tick()` → `'no-signal'` with `reason === 'no-beat'`.
  - `the camera reports that it isn't recording`: `live(m)`; `m.beat('cam', {captureOk: false}); m.tick()` → `'no-signal'`, `'camera-stopped'`.
  - `the camera leaves`: `live(m)`; `m.peerLeft('cam')` → `'no-signal'`, `'camera-left'`, `cameraId === null`.
  - `recovers when the heartbeats return`: after `no-beat`, `t = 20000; m.beat('cam', {captureOk: true}); m.tick()` → `'live'`, `reason === null`.
  - `after the camera leaves a new stream is needed`: `live(m)`; `peerLeft('cam')`; `cameraJoined('cam2')`; `beat('cam2', ok)`; `tick()` → still `'no-signal'`; `streamArrived('cam2')`; `tick()` → `'live'`.
  - `ignores a second camera`: `live(m)`; `cameraJoined('other')`; `streamArrived('other')` returns `false`; `beat('other', {captureOk: false})`; `tick()` → `'live'` and `cameraId === 'cam'`.
  - `a viewer leaving has no effect`: `live(m)`; `peerLeft('viewer')` → `'live'`.
  - `long search`: with no camera, `t = 29999; tick()` → `searchingTooLong === false`; `t = 30000; tick()` → `true`, and `state` is still `'searching'`.
  - `onChange only notifies on changes`: three `tick()` in a row in `live` → the handler was called once.

- [ ] **Step 2: Run and see them fail.** Run: `npm test -- monitor`. Expected: FAIL.

- [ ] **Step 3: Implement `SignalMonitor`.** Run: `npm test`. Expected: PASS.

- [ ] **Step 4: Implement `createAlarm`.** An 880 Hz oscillator, 300 ms beeps with 300 ms of silence, looping until `stop()`, scheduled with the `AudioContext` clock and not with timers (Safari throttles them with the screen locked). Fixed gain 0.6.

- [ ] **Step 5: Integrate into `viewer/screen.ts`.** "Tap to view" creates and resumes the `AudioContext` (the tap unlocks it). The link events feed the monitor; `tick()` every second. `streamArrived` false → that stream is ignored. On going to `no-signal`: red background, "NO SIGNAL", the reason text, `alarm.start()` and a "Silence alarm" button (stops the sound, keeps the warning). On returning to `live`: `alarm.stop()` and a normal screen. With `searchingTooLong`: the "long search" text, without an alarm. When the page returns to the foreground (`visibilitychange`): an immediate `tick()` and `play()` on the video.

- [ ] **Step 6: Extend the smoke test.** New case `closing the camera triggers the warning`: after being live, close page A → "NO SIGNAL" appears on B in under 15 s.

- [ ] **Step 7: Run everything.** Run: `npm test && npm run test:e2e`. Expected: PASS.

- [ ] **Step 8: Commit.** `git add -A && git commit -m "Add signal monitor and disconnection alarm"`

---

### Task 7: Listening with the phone locked, noise level and brightness

**Files:**
- Create: `src/viewer/meter.ts`
- Modify: `src/viewer/screen.ts`, `src/style.css`, `README.md`
- Test: `tests/meter.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function rmsLevel(samples: Float32Array): number   // 0..1: clamp((20·log10(rms) + 60) / 60)
  export function attachMeter(ctx: AudioContext, stream: MediaStream, onLevel: (level: number) => void): () => void
  export const BRIGHTNESS_MIN = 100, BRIGHTNESS_MAX = 300   // percentage
  ```

- [ ] **Step 1: Write the failing tests** in `tests/meter.test.ts`.

```ts
const sine = (amp: number) => Float32Array.from({ length: 2048 }, (_, i) => amp * Math.sin((2 * Math.PI * i) / 64))
test('silence is 0', () => { expect(rmsLevel(new Float32Array(2048))).toBe(0) })
test('full-scale sine ≈ 0.95', () => { expect(rmsLevel(sine(1))).toBeCloseTo(0.95, 2) })
test('sine at -40 dB peak ≈ 0.28', () => { expect(rmsLevel(sine(0.01))).toBeCloseTo(0.283, 2) })
test('below -60 dB is 0', () => { expect(rmsLevel(sine(0.0005))).toBe(0) })
test('an empty array is 0', () => { expect(rmsLevel(new Float32Array(0))).toBe(0) })
```

- [ ] **Step 2: Run and see them fail.** Run: `npm test -- meter`. Expected: FAIL.

- [ ] **Step 3: Implement `rmsLevel` and `attachMeter`** (an `AnalyserNode` with `fftSize` 2048 fed by `createMediaStreamSource`, not connected to the output; samples 10 times per second). Run: `npm test`. Expected: PASS.

- [ ] **Step 4: Integrate into `viewer/screen.ts`.**
  - The sound plays through its own `<audio autoplay playsinline>` with the same stream; the `<video>` is `muted`. That way the audio continues with the phone locked.
  - `navigator.mediaSession.metadata` with the title "Monitor de bebé"; the Media Session `play`/`pause` handlers call `audio.play()` again (pausing from the lock screen by accident is not allowed).
  - A noise level bar fed by `attachMeter`, with a peak marker for the last 10 s.
  - A brightness slider from 100 to 300 that applies `filter: brightness(N%)` to the video. It is remembered in `localStorage` (`bm.brightness`).
  - Wake Lock on the viewer too while the screen is visible (reuses `WakeKeeper`).

- [ ] **Step 5: Update the README** with the second round of iPhone testing:
  1. With B locked, is the audio still going after 10 minutes?
  2. Lock A (the camera): does the alarm go off on B? And with B locked too?
  3. Pull down Control Center on A and go back: does it recover by itself?
  4. Receive a call on B and hang up: does the audio come back?
  5. Leave it for 30 minutes: does A get hot? How much battery does it use while plugged in?

- [ ] **Step 6: Run everything and publish.** Run: `npm test && npm run test:e2e`. Expected: PASS. `git add -A && git commit -m "Add background audio, noise meter and brightness"` and `git push` (the repository has been public since Task 4).

- [ ] **Step 7: Hand Manu** the second round of testing and collect the results. Whatever fails comes back as a new task.
