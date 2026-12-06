# Visual redesign: the "Night-light" direction

Date: 2026-12-02. Manu saw a prototype with three directions and chose A.
Visual reference: `docs/superpowers/specs/2026-12-02-redesign-prototype.html`
(open it in a browser; only direction A counts, the other two were discarded).

## Purpose

The app works but looks like a test page: stacked system buttons,
diagnostic text in plain sight, no movement. Manu wants it to be pleasant,
inviting to use and to look like a professional application, with smooth
animations between states.

It is used at night, half asleep and in the dark. That overrides everything else.

## Goals

- The three screens (home, viewer, camera) with their own coherent visual identity.
- The important state is understood at a glance and sits over the video.
- The technical diagnostics are still available, but behind a tap.
- Meaningful movement on every state change.
- Noise can be seen out of the corner of the eye, without reading anything.

## Out of scope

- Changes to the connection, the local network filter, the alarm, the heartbeats, the
  capture watchdog or the protocol. Only the visual layer changes.
- New features: cry detection, light theme, installing as an app,
  other languages.

## What would be a failure

- An animation that delays or hides a warning. The red screen and the alarm
  appear immediately; the text is readable from the first frame.
- Cropping the baby: the video is never cropped to fill a gap.
- Heating up or draining the camera phone: once its screen is dimmed, nothing animates.
- Breaking the tap that unlocks sound on iOS (`audio.play()` inside the `click`).
- Losing a check from the current tests so that the new design passes.

## Approaches considered

1. **A · Night-light (chosen).** A warm night with an amber light; the video in a
   card with a halo that grows with the sound. It is the least dazzling.
2. **B · Instrument.** Full-screen video with floating controls and monospaced
   type. More technical; the controls cover part of the image.
3. **C · Moon.** A blue sky with a moon as a character. More childish.

How it is built (Claude's decision): custom CSS with variables, no framework or
animation library. When switching screens, the new one is mounted immediately, within
the same tap, and enters with a CSS animation; the View Transitions API is not used
because it defers mounting and on iOS the tap that grants permission for sound can't
wait. Springs are done with CSS curves. Reason: zero new runtime dependencies
and nothing to load from outside. The fonts are bundled (the
`@fontsource-variable/*` packages), not from a CDN.

## Identity

A single dark theme, on purpose (`color-scheme: dark`).

| Token | Value | Use |
|---|---|---|
| `--bg` | `#16131d` | background |
| `--surface` | `#221d2b` | cards, tray, sheets |
| `--surface-2` | `#2f2839` | buttons inside a card |
| `--fg` | `#f6eee2` | text |
| `--muted` | `#a9a0b3` | secondary text |
| `--accent` | `#f4b56a` | main action, halo, sound bars |
| `--accent-fg` | `#2b1a04` | text on the accent |
| `--ok` | `#9ad7ae` | live, local network only |
| `--warn` | `#ffcc66` | warnings |
| `--alert` | `#d93a40` | no signal, errors, recording stopped |

- Typefaces: **Fraunces** (variable, weight 600) for titles and card labels;
  **Figtree** (variable) for everything else. Figures with `tabular-nums`.
- Radii: 28 px on cards and video, 18 px on tray buttons, pill on
  states and switches.
- Icons: line-stroke SVG (1.8 px, round caps), in their own module.
  No emojis.
- Mark: an amber crescent moon with a glow (the prototype's). Also as an
  SVG favicon, a 180 px icon for iOS and `theme-color` `#16131d`.
- No background blur (`backdrop-filter`) is used over the video: the pills
  have a 55 % black background. Blur over live video drains the battery
  all night.

## Screens

A centered column of at most 480 px on the home screen. On "Viewer" and
"Camera", with a wide screen (≥ 820 px) or a phone in landscape, two columns: video on the
left and tray on the right.

The video card takes the aspect ratio of the incoming video (updated when it
changes) and is limited to the available height. Never `object-fit: cover`.

### Home

- Mark, "Baby monitor" and the tagline "Video and sound never leave your Wi-Fi."
- Two large cards, always in this order: **Viewer** ("Watch and listen from this
  phone") and **Camera** ("This phone stays with the baby"). "Viewer" gets the accent
  color if the device is paired, and "Camera" if it isn't.
- When unpaired, tapping "Viewer" shows the current notice as a notice card, below the
  cards.
- When paired, at the bottom: "Add another phone" (opens the QR sheet) and "Unpair".
- "Unpair" opens its own confirmation sheet instead of the browser's
  `confirm()`: "Unpair this device?", "You'll have to scan the QR code
  again.", buttons "Unpair" (red) and "Cancel".

### Viewer

- **Before the tap:** in the video slot, a large round button "Tap to
  view" with a soft glow, and below it "A tap is needed for the sound to play."
- **Searching:** in the video slot, breathing rings; the status pill
  says "Looking for the camera…". The long-search, camera-not-recording and
  link-error notices appear as notice cards below the video.
- **Live:** over the video, a round back button, the status pill (a green dot
  that pulses + the current status text) and the network pill.
- **Network pill:** "Local network only" (green), "Outside the local network" (red) or
  "Network unverified" (grey). A tap shows or hides today's "Route: …" line.
  If it is red, the line shows by itself.
- **Tray:** sound, a "Night mode" switch with its status line and its warning,
  and brightness (sun icon + slider).
- **Sound:** a row of bars with the recent history (about 12 s; each bar
  is the maximum of its half second). It replaces the bar with a peak mark: the
  history shows the same thing, and better. It is still a `role="meter"`. No numbers.
- **Halo:** around the video card, an amber glow whose intensity
  follows the current sound level. Made with an already blurred pseudo-element of
  which only the opacity changes.
- **Tap needed mid-session** (the browser blocked the sound): the same
  round button, on top of the video.
- **No signal:** a red layer opens from the center and fills the screen: an icon
  with waves, "No signal", the reason and "Silence alarm". When silenced, the layer
  shrinks into a red strip over the video (title + reason + "Alarm silenced")
  that stays there until the signal returns, so the image can be seen if there is one.
  A new reason opens the layer again, just as today it sounds again.

### Camera

- Over the preview: back, a "Recording" pill (a red dot that pulses) and an
  "N watching" pill (eye icon). If the capture isn't working, the first pill says "Stopped"
  in red and the reason appears as a notice card.
- Notices (another camera with the same QR code, link error, screen that can't be
  kept on) as notice cards below the preview.
- A tray with three icon actions with a short label: "Flip", "Night", "Add".
  Each keeps its full accessible name ("Switch camera", "Night mode",
  "Add another phone"). "Night" shows as on when night mode is applied.
  Below, the night mode status line and its warning.
- One line: "The screen dims by itself after 10 s and keeps recording."
- "Technical details" (collapsed): the lines "Camera controls: …" and
  "Capture: …". The "Capture:" line still also appears in the faint text of
  the dimmed screen, as today.
- **QR sheet:** slides up from the bottom with the title "Add another phone", the QR code on
  a large white card, "Scan it with the other phone's camera." and "Close".
  It closes with the button, by tapping outside or by itself after 60 s, as today. The first
  time it opens by itself, as today.
- **Dimmed:** same as today (black, almost invisible text that moves around),
  but it enters with a one-second fade. With the screen dimmed there is
  no animation running.

## Movement

| Where | What |
|---|---|
| Screen change | The incoming one rises and appears (≈ 350 ms). The outgoing one is removed immediately. |
| Home | Mark, cards and footer enter staggered. |
| Any button | Sinks when pressed (scale 0.97). |
| Status dot | Pulses. |
| Sound | Bars and halo intensity follow the level. |
| Night mode | The switch knob turns with a spring; the image changes with a fade. |
| Sheets (QR, confirm) | Slide up with a spring; the background darkens. |
| No signal | The red layer opens from the center in ≤ 400 ms; waves around the icon. |
| Searching / before the tap | Breathing rings; button glow. |
| Camera dimming | Fade to black. |

With `prefers-reduced-motion`, everything changes without animation.

## Constraints

- The texts that indicate a state today are kept (they may change place and
  style): "Live", "Looking for the camera…", the alarm reasons, "Night
  mode: on/off", "Route: …", "Capture: …". The new texts and the ones
  that change are in this document.
- Each screen is still `mount(root, deps)` returning `unmount()`. Texts
  in `src/texts.ts`. Strict TypeScript. No framework.
- The logic that decides (signal monitor, alarm, live state, watchdog,
  night mode) is not touched; only what is drawn with its results changes.
- Compatible with Safari on iOS 16.4 onwards: what an old Safari lacks
  (`linear()` curves, `@starting-style`) falls back to a normal curve or goes without
  animation, without breaking anything.
- The current unit and end-to-end tests keep checking the
  same things; their selectors are adapted, no cases are removed.

## What is left to the builder

Exact measurements, curves, timings within what is stated here, class names and the
split into modules, taking the prototype as the guide for the look.
