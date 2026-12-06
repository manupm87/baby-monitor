# Visual redesign ("Night-light") Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give the three screens (start, viewer, camera) the "Night-light" look and motion from the approved prototype without changing any behaviour.

**Architecture:** One hand-written stylesheet driven by CSS custom properties; each screen keeps its `mount(root, deps) → unmount()` contract and builds a `.screen` wrapper whose CSS animation plays on insertion. Two small shared UI modules (icons, bottom sheet). Decision logic (signal monitor, alarm, live status, capture watchdog, night mode, LAN filter, link) is not touched: only what is painted from its results.

**Tech Stack:** Vite 8, TypeScript 7 strict, Vitest 5, Playwright; no UI framework, no animation library. New build-time dependencies: `@fontsource-variable/fraunces`, `@fontsource-variable/figtree`.

**Spec:** `docs/superpowers/specs/2026-12-02-visual-redesign-design.md`. Visual reference: `docs/superpowers/specs/2026-12-02-redesign-prototype.html`, direction A only. Read both before any task.

## Global Constraints

- Tokens, exactly: `--bg #16131d`, `--surface #221d2b`, `--surface-2 #2f2839`, `--fg #f6eee2`, `--muted #a9a0b3`, `--accent #f4b56a`, `--accent-fg #2b1a04`, `--ok #9ad7ae`, `--warn #ffcc66`, `--alert #d93a40`. Single dark theme, `color-scheme: dark`.
- Type: Fraunces (variable, weight 600) for titles and card labels; Figtree (variable) for everything else; digits `tabular-nums`. Fonts are bundled, never loaded from a CDN.
- Radii: 28 px cards and video, 18 px tray buttons, pill for states and switches. Icons: inline stroke SVG, 1.8 px, round caps; no emoji.
- No `backdrop-filter` over video; pills over video use black at 55 %.
- The video is never cropped: no `object-fit: cover`; the video card takes the stream's aspect ratio.
- A screen change mounts the new screen synchronously inside the same user gesture. No View Transitions API, no deferred mount.
- `audio.play()` for the viewer's first tap stays inside the `click` handler.
- The red state and the alarm appear at once; the reveal animation lasts ≤ 400 ms and the text is readable from the first frame.
- With the camera screen dimmed, no animation is running. `prefers-reduced-motion: reduce` removes all animation.
- Safari iOS 16.4+: any `linear()` easing is preceded by a `cubic-bezier` declaration of the same property; nothing depends on `@starting-style` or View Transitions.
- Do not change: `src/link.ts`, `src/lan*.ts`, `src/house.ts`, `src/polyfills.ts`, `src/wakelock.ts`, `src/viewer/monitor.ts`, `src/viewer/alarm.ts`, `src/viewer/status.ts` (logic), `src/viewer/nightview.ts`, `src/camera/watchdog.ts`, `src/camera/capture.ts`, `src/camera/night.ts`, `src/camera/capturediag.ts`, and in the screens: the restart condition in `tick`, beat contents and timing, timers and their constants.
- State texts that exist today keep their wording ("Live", "Looking for the camera…", alarm reasons, "Night mode: on/off", "Route: …", "Capture: …"). All UI strings live in `src/texts.ts`, in Spanish (quoted here in English translation). No user-visible "house" ("casa").
- Every existing unit and e2e case keeps asserting the same behaviour; selectors are adapted, cases are not removed (the one exception is named in Task 2).
- Each task ends with `npm test`, `npm run build` and `npm run test:e2e` passing, and with screenshots of its screens (Playwright, 390×844, device scale factor 2, saved under the task's workspace folder, not committed) that the implementer has looked at.
- Commits on branch `construccion`, messages in English ending with `Co-Authored-By: Claude <noreply@anthropic.com>`. Do not push.

## Review Focus

1. **Narrow phone (320×568):** no screen scrolls sideways and no pill or button label is clipped. Test in each task: at that viewport, `document.documentElement.scrollWidth <= window.innerWidth` on the task's screen.
2. **Landscape phone (844×390) and wide desktop:** the video and every control are reachable (two columns, or vertical scroll); nothing is cut off. Test in Tasks 2 and 3: at 844×390 the `video` is visible and there is no sideways scroll.
3. **A stream that is wider than tall, and one taller than wide:** neither is cropped. Test in Task 2: the rendered `video` box ratio is within 2 % of `videoWidth / videoHeight`.
4. **Alarm while an animation is in flight or with reduced motion:** the red layer and "Silence alarm" are usable immediately; after silencing, the reason stays on screen and the video area is visible; a new reason opens the layer again. Tests in Task 2.
5. **Touch on the dimmed camera screen or outside an open sheet:** it only wakes the screen or closes the sheet; it never presses a control underneath. Tests in Task 3 (the existing dim test, adapted, plus one for the sheet scrim).

## Rulings (answers to a cold read of the spec; they bind every task)

1. **Camera status in tests.** Assertions on the combined "Recording · N watching" are split into the two pills. `T['camera status']` stays, used only by the dimmed text, whose test keeps its regular expression.
2. **Viewer with a stream but not "Live".** Breathing rings only while no stream is shown; with a stream, the video and the pills. The status dot is green only when the status text is `T['viewer live']`.
3. **Network pill.** Hidden until there is a route. The "Route: …" line stays in the DOM at all times with class `diag` and today's exact text (collapsed means visually hidden, not removed), so text assertions on it keep working.
4. **Aspect ratio before the first frame:** `3 / 4`, on both screens.
5. **"Technical details"** is a `<details class="tech">`; tests open it before asserting that its lines are visible.
6. **Sheets.** While a sheet is open, every sibling of its layer is `inert` (set on `open()`, removed on `close()`), so nothing behind it can be pressed or found twice by role. Tests close the QR with "Close" or the scrim, never by clicking its centre. The unlink test asserts the sheet's title and body text instead of the native dialog's message.
7. **One element per message.** The viewer's status pill keeps the class `status` and is the only element with the status text. The red layer and its banner are the same container in two states (a class), with one title element and one reason element; never two copies of "No signal" in the DOM.
8. **Dimmed camera.** `dim.hidden` stays the state; the fade is a CSS animation that starts when the layer appears, and the layer takes touches from its first frame. While dimmed, the screen wrapper carries a class that stops every other animation.
9. **Camera start-up.** Until the first capture attempt resolves, the first pill is neutral: `'camera starting': 'Opening the camera…'` (tone `muted`), never "Stopped".
10. **Card names.** Start-screen cards use `aria-labelledby` (title) and `aria-describedby` (description), so their accessible name is exactly the short label.

---

### Task 1: Foundation and start screen

**Files:**
- Create: `src/ui/icons.ts`, `src/ui/sheet.ts`, `public/favicon.svg`, `public/apple-touch-icon.png` (180×180)
- Modify: `src/style.css` (rewritten around the tokens), `src/main.ts` (font imports only), `index.html`, `src/setup/screen.ts`, `src/texts.ts`, `package.json`
- Test: `e2e/smoke.spec.ts` (start-screen cases), `tests/texts.test.ts` if it lists keys

**Interfaces:**
- Produces:
  - `icon(name: IconName): SVGSVGElement` with `IconName = 'eye' | 'camera' | 'moon' | 'back' | 'chevron' | 'qr' | 'flip' | 'shield' | 'bell-off' | 'sun' | 'plus' | 'no-signal'`. The SVG is `aria-hidden`.
  - `createSheet(opts: { title: string; content: (Node | string)[]; onClose?: () => void }): Sheet` with `Sheet = { readonly el: HTMLElement; open(): void; close(): void; readonly isOpen: boolean }`. `el` (class `sheet-layer`) holds a scrim and a `role="dialog"` panel labelled by the title. The `hidden` attribute of `el` is set and cleared synchronously by `close()`/`open()` (callers and tests rely on it); the entrance animates with CSS on appearance. A click on the scrim calls `close()`; `onClose` runs on every close. While closed nothing in it is focusable. While open, every sibling of `el` is `inert` (Ruling 6).
  - CSS component classes used by later tasks: `.screen` (wrapper each screen appends to `root`; plays the enter animation), `.card`, `.pill` (+ `.pill-ok`, `.pill-alert`, `.pill-muted`), `.dot` (pulsing state dot), `.round` (round icon button), `.notice` (+ `.notice-warn`, `.notice-error`), `.tray`, `.switch`, `.feed` (video card that follows `--ar`, the stream's aspect ratio, default `3 / 4`), `.btn`, `.btn-danger`, `.link`.
- Texts added or changed (keys in `src/texts.ts`; texts in English translation): `'home tagline': 'Video and sound never leave your Wi-Fi.'`, `'viewer description': 'Watch and listen from this phone'`, `'camera description': 'This phone stays with the baby'`, `'qr button': 'Add another phone'`, `'unpair button': 'Unpair'`, `'unpair title': 'Unpair this device?'`, `'unpair confirm': 'You’ll have to scan the QR code again.'`, `cancel: 'Cancel'`, `close: 'Close'`, `'qr title': 'Add another phone'`, `'qr scan': 'Scan it with the other phone’s camera.'`. Remove `'qr close'` when its last use goes (Task 3).

- [ ] **Step 1: Dependencies and shell.** `npm i -D @fontsource-variable/fraunces @fontsource-variable/figtree`; import both at the top of `src/main.ts` after `./polyfills`. In `index.html` add `<meta name="theme-color" content="#16131d">`, the SVG favicon and the apple touch icon, with paths that work under `base: './'`. The mark is the amber crescent of the prototype on `#16131d`.
- [ ] **Step 2: Rewrite `src/style.css`** around the tokens and the component classes above. Keep, with their current meaning, every class the camera and viewer screens still use until Tasks 2 and 3 replace them (they must keep working and passing e2e, restyled by the base rules). Global: `#app` fills the dynamic viewport with safe-area padding; `button` press feedback `scale(.97)`; visible `:focus-visible`; `@media (prefers-reduced-motion: reduce)` disables animations and transitions.
- [ ] **Step 3: Write `src/ui/icons.ts` and `src/ui/sheet.ts`** to the interfaces above.
- [ ] **Step 4: Update the e2e start-screen cases first (they must fail):** the fresh-device case still expects "Camera" and "Viewer" as buttons (accessible names exactly `T['camera button']` and `T['viewer button']`) and no "house"; unlinking goes through the sheet: press `T['unpair button']`, the dialog shows `T['unpair title']`, "Cancel" keeps the code, "Unpair" inside the dialog removes it; "Add another phone" opens a dialog whose canvas has `data-url` equal to `shareUrl(...)`, and a click on the scrim closes it without pressing anything underneath. Add the Review Focus 1 check for the start screen.
- [ ] **Step 5: Rebuild `src/setup/screen.ts`** to the spec's "Home": mark, title, tagline; cards "Viewer" then "Camera" (each a single `button` whose accessible name is exactly the short label; the description is `aria-hidden` or attached with `aria-describedby`); the accent card is "Viewer" when `code` exists and "Camera" when it does not; unlinked notice as `.notice`; footer "Add another phone" (QR sheet) and "Unpair" (confirm sheet replacing `confirm()`). Children enter staggered. Behaviour of `persist`, `firstCamera`, `forget` unchanged.
- [ ] **Step 6: Verify.** `npm test`, `npm run build`, `npm run test:e2e` pass. Take and look at screenshots: start unlinked, start linked, unlinked notice, QR sheet, confirm sheet, and the camera and viewer screens as they are now (they must still be usable).
- [ ] **Step 7: Commit.**

### Task 2: Viewer screen

**Files:**
- Modify: `src/viewer/screen.ts`, `src/viewer/comforts.ts`, `src/viewer/meter.ts`, `src/diag.ts`, `src/style.css`, `src/texts.ts`
- Test: `tests/meter.test.ts`, `tests/diag.test.ts`, `e2e/smoke.spec.ts` (viewer cases)

**Interfaces:**
- Consumes: `icon`, `createSheet` (not needed here unless useful), the CSS classes of Task 1.
- Produces:
  - `class LevelHistory { constructor(slots?: number /* 24 */, slotMs?: number /* 500 */); push(level: number, now: number): readonly number[] }` in `src/viewer/meter.ts`: returns `slots` values, oldest first, each the maximum level seen in its `slotMs` window, `0` for windows with no sample; windows are aligned to `now`, so a gap in samples shifts the history. `PeakHold` and `PEAK_WINDOW_MS` are removed with their tests (the history replaces the peak mark; this is the one allowed removal).
  - `routeBadge(lanOnly: boolean | null): { key: 'network local' | 'network outside' | 'network unverified'; tone: 'ok' | 'alert' | 'muted' }` in `src/diag.ts`.
- Texts (in English translation): `'network local': 'Local network only'`, `'network outside': 'Outside the local network'`, `'network unverified': 'Network unverified'`, `sound: 'Sound'`, `'viewer start help': 'A tap is needed for the sound to play.'`, `'viewer no signal': 'No signal'`, `'alarm silenced': 'Alarm silenced'`.

- [ ] **Step 1: Failing unit tests.** `LevelHistory`: empty → 24 zeros after the first push except the last slot; two samples in the same slot keep the maximum; a sample 500 ms later lands in the next slot; after 12 s without samples every older value has left; `slots` and `slotMs` are honoured. `routeBadge(true)` → `{ key: 'network local', tone: 'ok' }`, `false` → `{ key: 'network outside', tone: 'alert' }`, `null` → `{ key: 'network unverified', tone: 'muted' }`.
- [ ] **Step 2: Implement both; unit tests pass.**
- [ ] **Step 3: Update the viewer e2e cases first.** Same behaviours, new structure. The noise case asserts on the bars: the meter (`role="meter"`, name `T['noise level']`) is visible and, with the fake microphone's tone playing, at least one bar's level is above 0.2 (expose each bar's level as `data-level`). The LAN case asserts the pill text and that the "Route: …" line appears after pressing the pill (and by itself in the alert tone). Add: Review Focus 1 and 2 on the viewer; Review Focus 3 (video box ratio within 2 % of the stream's); Review Focus 4: in the "closing the camera triggers the warning" flow, the layer with `T['viewer no signal']`, the reason and `T['alarm button']` is visible, pressing it stops the oscillators as today, hides the layer, leaves a banner with the reason and `T['alarm silenced']`, and the video card is visible; `#app` keeps the `no-signal` class while lost.
- [ ] **Step 4: Rebuild the viewer DOM** (`screen.ts`, `comforts.ts`) to the spec's "Viewer". Mapping from today's results, without changing how they are computed: `view.tap` → round "Tap to view" button (in the video slot before joining, over the video afterwards); `view.status` → status pill text, with the dot `ok` and pulsing when it equals `T['viewer live']`, `muted` and pulsing when `T['viewer searching']`, `warn` otherwise; `view.longSearch`, `view.info`, link error → `.notice` cards under the video; `view.lost && !latch.silenced` → full red layer; `view.lost && latch.silenced` → red banner over the video card; route → `routeBadge` pill that toggles the existing "Route: …" line, hidden while there is no route. The `<video>` keeps `muted`, `playsInline`, `autoplay`; on `loadedmetadata` and `resize` set `--ar` on the card from `videoWidth / videoHeight`. Sound: bars from `LevelHistory` (transform only) and `--lvl` (current level, 0–1) on the video card for the halo, whose pseudo-element is pre-blurred and only changes opacity. Brightness, night button, night label and warning keep their behaviour; the night control is styled as `.switch`.
- [ ] **Step 5: Verify.** Unit, build, e2e pass. Screenshots looked at: before the tap, searching, live (with the fake stream), night on, no signal (layer), silenced (banner), 320×568 live, 844×390 live.
- [ ] **Step 6: Commit.**

### Task 3: Camera screen, README

**Files:**
- Modify: `src/camera/screen.ts`, `src/style.css`, `src/texts.ts`, `README.md`
- Create: `docs/img/inicio.png`, `docs/img/ver.png`, `docs/img/camara.png`
- Test: `e2e/smoke.spec.ts` (camera cases)

**Interfaces:**
- Consumes: `icon`, `createSheet`, CSS classes of Task 1.
- Texts (in English translation): `'camera recording': 'Recording'`, `'camera viewers': '{n} watching'`, `'camera stopped': 'Stopped'`, `'action flip': 'Flip'`, `'action night': 'Night'`, `'action add': 'Add'`, `'camera dimmed': 'The screen dims by itself after 10 s and keeps recording.'`, `'technical details': 'Technical details'`. `'camera status'` stays for the dimmed text. `'qr close'` is removed.

- [ ] **Step 1: Update the camera e2e cases first.** Same behaviours: where a case asserted `.status` equal to `fill(T['camera status'], { n })`, assert the two pills ("Recording" and "{n} watching"); where it asserted a capture error in `.status`, assert the "Stopped" pill and the error text in a `.notice`; the QR is the sheet (dialog) with the canvas `data-url`, closing by the "Close" button, by the scrim and by itself after `QR_CLOSE_MS`; the dim cases keep `.dim`, `.dim-text` and the regular expression on "Capture:". Buttons are found by their full accessible names (`T['switch camera button']`, `T['night button']`, `T['qr button']`). Add Review Focus 1, 2 and 5 (with the QR sheet open, a click on the scrim closes it and does not toggle night mode or leave the screen).
- [ ] **Step 2: Rebuild the camera DOM** to the spec's "Camera": over the preview, back button, "Recording"/"Stopped" pill and viewers pill; notices under the preview (duplicate camera, link error, wake-lock warning, capture error); tray with the three actions (short visible label, full accessible name, "Night" pressed state from the existing `nightDisplay`), the night state line and warning, and the dimming hint; `<details>` "Technical details" with the controls line and the "Capture:" line; QR in `createSheet` (first-run auto-open, 60 s auto-close, and the rule that the screen does not dim while it is open all preserved; `wake()` must read the sheet's open state where it read `qrOverlay.hidden`); dim layer unchanged in logic, entering with a one-second fade (animation on appearance, not a transition tied to `hidden`). The preview card follows the stream's aspect ratio like the viewer's.
- [ ] **Step 3: README.** Update the usage steps and both device checklists to the new labels and places ("Technical details" for the "Capture:" line, the network pill for "Route:", the sound bars instead of the bar with a peak mark, the red layer and its banner). Add the three screenshots at the top (390×844, device scale factor 2, taken with Playwright and the fake camera).
- [ ] **Step 4: Verify.** Unit, build, e2e pass. Screenshots looked at: recording with 0 and 1 viewer, night on, QR sheet, details open, capture error, dimmed, 320×568, 844×390.
- [ ] **Step 5: Commit.**
