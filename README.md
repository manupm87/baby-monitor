<p><img src="public/favicon.svg" alt="" width="72"></p>

# Nana Baby Monitor

**The baby monitor that never leaves your Wi-Fi.** By Dobra Tech Labs.

As close as a lullaby. As private as your home.

Nana turns the phones you already own into a baby monitor. There is a native iPhone app ([`ios/`](ios/README.md)) and a web app for using an iPhone as a baby camera at home; this document is mostly about the web app.
One device, the camera, streams live with its camera and microphone. The other devices, the viewers, open the same web app and see and hear the baby.
Nothing is recorded or stored: video and sound travel live, encrypted, directly between the devices over the home Wi-Fi; the internet is only used for the devices to find each other.

The app is available in English and Spanish: it follows the browser's language (English if it is neither).

Website: https://nanababy.cam/ (the landing page, in Spanish; in English at [`en/`](https://nanababy.cam/en/)).
Web version, the one you use: https://nanababy.cam/app/

> **This is a home-made aid. It is not a certified safety device or a medical device.**
> **It does not replace watching over the baby.**

<p>
  <img src="docs/img/inicio.png" alt="Home screen: “Viewer” and “Camera”" width="260">
  <img src="docs/img/ver.png" alt="Live viewer, with the sound bars and night mode" width="260">
  <img src="docs/img/camara.png" alt="The camera streaming, with “Flip”, “Night” and “Add”" width="260">
</p>

## The website: landing page and web version

The website has three pages:

- The root is the **landing page**, in Spanish: what it is, how it works (with an animation of the pairing), the features (each with its own animated demo), privacy, the versions (the web version, the iPhone app and the Android app), the requirements and the FAQ. The same page in English is at `en/`.
  It is static HTML, with no scripts drawing anything: it is generated at build time from `src/landing/` (the texts are in `src/landing/texts/es.ts` and `en.ts`).
  The animations are CSS only, with no libraries: they run while they are in view and stay still when "Reduce Motion" is turned on in the system.
- `app/` is the **web version** ("lite"): the original app, the one that streams and the one that watches. Everything else in this document is about it.

The web version used to live at the root, and what was already handed out still works:

- An old pairing link (the QR code or "Copy link" from before, with `#casa=…` at the root) leads to the web version with the same code. New links already point to `app/` and use `#house=…`.
- An already paired device that opens the root goes straight to the web version. To see the landing page from it, use "About" on the web version's home screen (it opens the root with `?info`, which skips that redirect).

The landing page does not redirect by language: if the browser prefers the other language, it offers it in a line at the top. It stores nothing; the root only reads whether the device is paired.

The iPhone app is in development (in [`ios/`](ios/README.md)) and the page presents it that way, with no date and no download link.
The day it has an App Store listing, it is enough to set its address in `APP_STORE_URL` (`src/landing/site.ts`): the page swaps "In development" for the download button. The texts on that card talk about intentions ("this is what we're aiming for"); they need reviewing that day.
The app and the web version don't pair with each other.
The Android app is shown as "Future development": it will come after the iPhone app and has no date. So far only its core exists, without screens ([`android/`](android/README.md)); it speaks the same protocol as the iPhone app ([`docs/protocol.md`](docs/protocol.md)).

## Status

This is a first version. Today it does this: stream from the camera, pair the viewers with a QR code and watch the stream on them.
The camera keeps the screen on (if Safari allows it), dims it if nobody touches it, and reopens its camera by itself if it stops streaming.
The viewer warns if it loses the signal: a red overlay with "No signal", the reason and an alarm that beeps. Also if its own sound stops and doesn't come back within 5 seconds.
The viewer has sound bars showing the last 12 seconds (each bar is the loudest point of its half second), a brightness slider for the image, and it also keeps the screen on while watching.
The viewer's sound is separate from the image so that it can keep playing with the device locked. This still needs checking on a real iPhone.

"Night mode" is experimental: it asks the camera for fewer frames per second so that each one gets more light, and brightens the image on the viewer.
It is not night vision: the iPhone has no infrared, and in total darkness nothing will be visible.

## How to use it

1. On the device that stays with the baby, open the web version in Safari (from the landing page, "Use the web version") and tap "Camera". Allow access to the camera and the microphone.
   Over the preview you can read "Streaming" and "Viewers: 0". The number goes up with each viewer.
   If the camera isn't streaming, the first pill says "Stopped" in red and the reason appears in a notice below.
2. The first time, as soon as it is streaming, a sheet with the QR code slides up by itself: "Add viewer".
   The camera now keeps its pairing code for next time; on later occasions the QR code doesn't appear by itself.
3. Scan that QR code with the other device's camera and open the link in Safari.
   For a computer, or to send it in a message, tap "Copy link" on that same sheet: it is the same link as the QR code. Anyone who has it and is on your Wi-Fi can watch and listen.
   The link opens the viewer directly and the device becomes paired.
   If the link reaches you in a message and doesn't open by itself, open the web version, tap "Viewer", paste it into the field on the sheet and tap "Pair".
   On the camera, "Close" or a tap outside the sheet closes the QR code; otherwise it closes by itself after a minute.
   After 10 seconds without being touched, the screen goes black with the status very faint. A tap shows it again.
4. On the other device, tap "Tap to view" (a tap is needed for the sound to play).
   While it searches, it shows "Looking for the camera…". When the video arrives and the sound plays, it shows "Live".
   Next time, just open the web app and tap "Viewer" (a paired device reaches the web version even if it opens the root).
5. Below the video are the sound bars, "Night mode" and the brightness. Around the video, an amber glow lights up with noise.
   Brightness goes from 100 % to 300 % and the device remembers it.
   "Night mode" asks the camera for it. Below it you can read what the camera has actually done: "Night mode: on" or "Night mode: off".
   If the camera can't, after 6 seconds "The camera doesn’t support night mode." appears.
   With night mode on, the image gets more contrast and the brightness goes up to at least 200 %; turning it off puts the brightness back as it was.
   Night mode can be changed from the camera or from any viewer: the last tap wins, and every screen shows what the camera has actually applied.
   The button in the corner of the video makes it full screen (also with the device rotated): at the top are the status and the button to exit, which move out of the way after 3 seconds until the next tap, and at the bottom an amber glow follows the noise. If the red alert goes off, full screen exits by itself.

If another app or a call takes over the viewer's sound, the monitor stops playing and stops showing "Live" ("No sound on this device · retrying…").
The web app retries the sound by itself every second, and if after 5 seconds it still isn't playing, it turns the screen red with "The sound has stopped on this device" and beeps (if the device lets the alarm sound). When the sound comes back, it clears by itself. If the browser asks for a tap, "Tap to view" appears.
With the device locked, iOS may suspend the page: then it neither retries nor beeps. This still needs checking on a real iPhone.
On a locked viewer, the play and pause buttons on the lock screen should bring the sound back (the baby can't be paused by accident). This still needs checking on a real iPhone.

On the camera, the back button (the arrow at the top left) stops streaming. To add more viewers while streaming, tap "Add" on that same screen. "Close" or a tap outside closes the QR code. Streaming doesn't stop.
On a device that isn't paired yet, the home screen shows three steps to get started and "Viewer" says "Scan the camera’s QR code first"; tapping it doesn't open the viewer: a sheet explains it and lets you paste the link. If the link isn't valid, it says so and stores nothing.
"Flip" (switch camera) goes from the back camera to the front one and vice versa. While the other camera starts up, the viewers may beep for a couple of seconds.
On the camera, "Technical details" (collapsed, below the buttons) has the line "Camera controls: …", which says which settings its camera offers (for example frameRate and its range). It helps to know how much night mode can do.

If the camera can't keep the screen on, it says so: "This browser can’t keep the screen on. Turn off Auto-Lock in Settings."
If it says "Another camera is already streaming with the same QR code.", there are two devices in camera mode with the same pairing code.

The viewer raises the alarm if 8 seconds go by with no news from the camera, if the camera says it has stopped streaming, if the camera leaves or if its own sound has been stopped for 5 seconds.
The alarm sounds like a soft two-note chime that repeats every 4 seconds.
"Silence alarm" stops the chime, and the red overlay shrinks into a red strip over the video (with the reason and "Alarm silenced") that stays until the signal returns. If it is lost again, it sounds again.
With the viewer locked, iOS may delay or silence the alarm. This still needs checking on a real iPhone.
If it doesn't find the camera after 30 seconds, it says so and explains what to check, without an alarm.
If it finds the camera but the camera says it isn't streaming, it says so ("The camera has stopped streaming"), also without an alarm.

Over the video, a pill says which way it is going: "Local network only" (green), "Outside the local network" (red) or "Network unverified" (grey).
Tapping it shows the diagnostic line, for example "Route: host → host · LAN only" (if it is red, it shows by itself).
"LAN only" appears only if the browser shows the other device's address and it is on the home network (private, a ".local" name or on the same IPv6 network).
If the browser hides it, it says "unverified".
If it says "NOT LAN only", the video isn't going only over the home Wi-Fi (the web app closes those connections as soon as it sees them).

The back button (the arrow) leads to the home screen. On the home screen, at the very bottom, "How it works" explains it in a sheet, "Privacy" says what is stored and what goes over the internet, "About" leads to the landing page, and the last line warns that it is an aid and not a medical device (the viewer also says so before the first tap). "Unpair this device" asks for confirmation and deletes the pairing code from that device only: the others stay paired with each other. To watch on it again, the camera's QR code has to be scanned again; if "Camera" is tapped on it, a new pairing is created and the viewers have to be added again.

## Requirements

- All devices on the same Wi-Fi. Guest networks won't work. Neither will networks with "client isolation".
- The camera iPhone plugged in, with the web app in the foreground.
  The web app keeps the screen on by itself. Only if the notice that it can't appears, turn off Auto-Lock in Settings.
- On iPhone, viewers use Safari. Don't open it as an app from the Home Screen: the web manifest (`public/manifest.webmanifest`) says `display: browser`, so an icon added to the Home Screen opens it in Safari anyway (iOS 26 would otherwise open it as a web app, which hasn't been tested).
- iOS 16.4 or later. It is only tested on the devices in the test list below; on others, it is unverified.
- Internet at the moment of connecting. Once connected, video and audio continue without internet.
  But reconnecting (reloading the camera, a viewer joining or coming back) needs internet again.
- After an update of the web app, reload the page on every device. An old page can't find a new one.
- The viewer's sound belongs to the web app only while nothing else uses it: a call or another app playing sound stops it (see above).

## What goes over the internet and what doesn't

The devices find each other through public Nostr relays (with the Trystero library).
The list of relays is ours (`src/relays.ts`): five at once, and it is enough for one to work.
If the camera doesn't show up that way, there is a fallback route: public WebTorrent trackers (also in `src/relays.ts`).
The camera is always on both (on the fallback it only listens); the viewer tries the fallback if it doesn't find the camera over Nostr within 20 seconds, and keeps alternating until it finds it.
Through either of them only the handshake to connect goes: a few KB, encrypted with the pairing code.

Video and audio go directly from one device to another, with no servers in between.
The web app configures no ICE, STUN or TURN servers. In addition, it only offers and only accepts local network addresses (the private home ones and ".local" names), rejects any other route and closes a connection if it sees that the other device isn't on the local network.
If the browser hides the other device's address, the web app can't see the route: that is why the diagnostic line may say "unverified".

The pairing code is created only on the camera the first time "Camera" is tapped, and is shared with the QR code.
It travels only in the URL fragment (the part after `#`), which the browser doesn't send to the server.
Each device keeps it for next time (in `localStorage`, `bm.house`; "Unpair this device" deletes it).
The viewer also remembers the brightness (`bm.brightness`). Nothing else: Trystero runs without a persistent identity, so nothing is left in IndexedDB.
No accounts, no cookies, no analytics and no ads. The relays and the website's host see the IP address, as with any website.

## Test with two iPhones

### First round

Before starting, reload the web app on every device (so that they all have the same version).

1. iPhone A, in Safari: open the web app (if it was already paired, first "Unpair this device") → "Camera" → allow camera and mic. Does the QR sheet, "Add viewer", slide up by itself?
2. With iPhone B's camera, scan that QR code and open it in Safari. Does it open directly with "Tap to view"? On A, close the QR code with "Close".
3. On B: "Tap to view". Does the video appear? How long does it take? Can you hear it?
4. What does the network pill on B say? Tap it: what does the "Route" line say?
5. Lock B: does the audio keep playing?
6. With mobile data off and only Wi-Fi on both: is it still the same?
7. On A, with Auto-Lock turned on in Settings: does the screen-on notice appear? Leave A untouched for 10 minutes: is the screen still on (black, with the faint status) and is B still watching?
8. On A: "Flip". Does B see the other camera without having to reconnect? (It may beep for a couple of seconds while it starts.)
9. With A streaming, open the iPhone's Camera app for a moment and go back to Safari. Does A start streaming again by itself within a few seconds? Does B see it again?
10. With B live, close Safari on A. Does B turn red with "No signal" and beep in under 15 seconds? "Silence alarm": does the red strip stay over the video? Repeat with B locked and with B's silent switch on: does it beep anyway?
11. B with mobile data and Wi-Fi off: "Viewer" → "Tap to view". It should stay on "Looking for the camera…" (the video can't go over the internet).
12. With B live: make noise next to A. Can you hear it on B at the same time as the sound bars and the glow go up?

### Second round

A is the camera iPhone and B the viewer, as in the first round. Both are already paired: on A just "Camera" and on B "Viewer" → "Tap to view".

1. With B locked, is the audio still going after 10 minutes?
2. Lock A (the camera): does the alarm go off on B? And with B locked too?
3. Pull down Control Center on A and go back: does it recover by itself?
4. Receive a call on B and hang up: does the audio come back? During the call, does B turn red with "The sound has stopped on this device"?
5. Leave it for 30 minutes: does A get hot? How much battery does it use while plugged in?
6. In a dark room, tap "Night mode" on B: does it show "Night mode: on"? Is it easier to see than without it?
7. Write down what the "Camera controls" line says on A (in "Technical details").
8. With B locked, tap pause and then play on the lock screen: does the sound come back?
9. Play music in another app on B: does the monitor stop? Does it come back by itself when the music stops? Does it beep after 5 seconds?
10. Reload the web app on A (and tap "Camera" again): does B go back to "Live" by itself, without touching it?
11. Turn B's Wi-Fi off and on again: does B beep and then recover by itself?
12. A whole night with A plugged in: is B still live in the morning? Has it beeped for no reason?
13. If A's camera fails or cuts out, write down what the "Capture:" line says on A, in "Technical details" (it can also be read, faintly, with the screen dimmed).

## Native app

An iOS app is in preparation in `ios/` (see `ios/README.md`): with no internet, the devices find each other over the Wi-Fi with Bonjour. It doesn't talk to this web app.

## Development

```sh
npm install
npm run dev        # local server
npm test           # unit tests (Vitest)
npm run test:e2e   # smoke test (Playwright); uses public relays, doesn't run in CI
npm run relays:check              # can each relay in src/relays.ts be used for pairing?
npm run relays:check -- --all     # also the library's ones, to renew the list
npm run og                        # the landing page's share images
```

`relays:check` opens two isolated browsers (Playwright's Chromium) that pair using a single relay (or fallback tracker), one at a time.
It exits with an error if the healthy Nostr relays in the list drop below `MIN_HEALTHY` (3 of 5): pairing still works, but the list needs renewing. The trackers are shown, but don't count towards the error.

`npm run build` puts the website in `dist/`: `index.html` and `en/index.html` (the landing page) and `app/index.html` (the web version).
In `npm run dev` the paths are the same: `/`, `/en/` and `/app/`.
The landing page tests (`tests/landing.test.ts` and `e2e/landing.spec.ts`) don't need relays.

`npm run og` redraws the images that accompany a shared link (`public/og-es.png` and `public/og-en.png`) from the page itself; it has to be rerun if the front page title or the illustration changes.
The website's public address is in `SITE_URL` (`src/landing/site.ts`): it goes in the tags that require a full address. It is the custom domain, nanababy.cam (GitHub Pages; DNS at Namecheap). The old address, manupm87.github.io/baby-monitor/, redirects to it.
Every push to `main` publishes it to GitHub Pages with `.github/workflows/pages.yml`.
`.github/workflows/relays.yml` runs `relays:check -- --all` every Monday and manually from the Actions tab; if it fails, GitHub sends an email.

## License

The code is public so that anyone can read it and check what it does.
It is offered under the [PolyForm Noncommercial 1.0.0](LICENSE.md) license: it can be used, modified and shared for any noncommercial purpose, keeping the license notice.
Commercial use requires permission from Dobra Tech Labs SL.
It is not an open-source license in the OSI sense: the code is available, but it can't be sold or exploited commercially.

Copyright 2026 Dobra Tech Labs SL.
