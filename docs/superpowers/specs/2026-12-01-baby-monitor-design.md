# Baby monitor: design

Date: 2026-12-01. Approved by Manu in conversation.

## Purpose

Watch over the baby's sleep with the phones already at home. One iPhone is
left by the crib recording with camera and mic from a web page; the rest of
the devices at home open the same web page to see and hear it.

## Goals

- Open the web page and see the child, without installing anything.
- Video and audio travel only over the home Wi-Fi, from device to
  device.
- No server of our own: the website is static.
- Last the whole night without anyone touching the camera phone.
- A signal loss must never be mistaken for "the baby is asleep".

## Out of the first version

Recording, cry detection with notifications, talking to the baby from the other
phone, night vision.

## What would make it a failure

- The stream leaving the local network.
- The camera cutting out silently without the parents noticing.

## Constraints

- All devices are iPhones at first (Safari). It must also work in desktop
  browsers.
- The development PC runs Windows: without a Mac, there is no native iOS app.
- Camera and mic only work on HTTPS pages.
- A web page can't open ports or discover devices on the local network
  (checked in December 2026: Direct Sockets only on ChromeOS, Local
  Peer-to-Peer is a draft).
- iOS cuts off the camera if the page goes to the background or the phone
  locks: the camera iPhone must have its screen on, the web page in the
  foreground, and be plugged in.
- On iPhone, audio with the phone locked is only reliable in Safari, not as an
  app installed on the Home Screen.
- Guest networks or Wi-Fi with client isolation don't work, and there is no
  possible alternative.

## Approaches considered

1. **Static website + encrypted handshake over public relays (chosen).** The
   devices find each other through Nostr relays and exchange a few KB
   encrypted with a house code. Video and audio go directly over the
   Wi-Fi. Internet is needed at the moment of connecting, not afterwards.
2. **Manual pairing by QR code.** No third parties, but each viewer would
   have to scan a QR code in each direction with both phones at hand.
   Impractical with the phone already placed by the crib.
3. **Small program on a PC at home.** Works without internet, but it stops
   being a static website and requires the PC to be on.
4. **Native app on the camera phone.** It is what would allow advertising on
   the local network, but with iPhones it requires a Mac and a developer
   account, and it doesn't remove the screen-on limitation.

Manu chose 1: he wants a static website, and all the phones are iPhones.

## Design

A single page with two modes, "Camera" and "Viewer".

**House code.** The camera iPhone generates it the first time (random,
long) and shows it as a QR code with a link to the web page. The code travels in the
URL fragment (`#`), which is not sent to the server. The others scan it
once and it stays stored on the device. After that, just open the web page.

**Camera mode.**
- Back camera and mic.
- Prevents auto-lock (Wake Lock) and requests it again if the page
  returns to the foreground.
- After a few seconds it switches to a dimmed black screen; a tap wakes it.
- Watches the capture: if a track ends or stops producing frames, it restarts it.
- Shows how many devices are watching.

**Viewer mode.**
- One tap to start (iOS requires it to play audio).
- Video and sound. The audio plays through an audio element so it keeps going with the
  phone locked.
- Noise level indicator.
- Software brightness control for a dark room.
- Disconnection warning: if the signal is lost, an alarm sounds and it is shown
  on screen.

**Network.**
- Pairing with Trystero over Nostr relays; the house code is both
  the room and the password that encrypts the handshake.
- `iceServers: []`: no STUN or TURN, so only routes within the local
  network exist.
  Correction (final review): that only removes STUN and TURN; `host`
  candidates can carry public addresses (global IPv6), so the web page
  also filters candidates to private addresses in both directions and
  closes a connection whose visible route is not local.
- Camera mode sends; Viewer modes only receive.

## Claude's decisions (not Manu's)

- Vite + TypeScript with no framework; Trystero packed into the bundle so as not to
  depend on CDNs.
- Publishing on GitHub Pages under Manu's account, with his confirmation
  before publishing.
- The interface in Spanish.
- Build order: first a minimal connection test between two
  iPhones, because there is an unconfirmed point that everything else depends on.

## Risks, from most to least likely

1. The camera iPhone locks, goes to the background or someone pulls down Control
   Center, and the capture dies. Mitigation: Wake Lock, capture
   watchdog and a disconnection warning on the viewers.
2. The viewer's audio cuts out on iPhone after a call or in an installed
   app. Mitigation: use Safari; automatic reconnection.
3. A viewer iPhone, which doesn't grant camera permission, fails to connect
   without STUN. Theory says it connects; there is no current source confirming it.
   It is checked in the minimal test. Plan B: ask the viewer for mic permission
   only so that it exposes its local IP, without sending anything.
4. The public relays don't respond when a device reconnects in the
   middle of the night. Mitigation: several relays at once.
5. Heat and battery of the camera phone all night.
6. Poor image in the dark: a dim light in the room is needed.

## Disclaimer

It is a home-made aid, not a certified safety device.
