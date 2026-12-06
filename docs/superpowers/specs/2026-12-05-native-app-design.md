# Native app (iOS, then Android): design

Date: 2026-12-05. Approved by Manu in conversation.

## Purpose

The same as the web app, but without its limits: the viewer should play sound and beep with
the phone locked, the camera shouldn't depend on what Safari allows, and
connecting shouldn't need the internet.

## Goals

- An iOS app that acts as the camera or as a viewer, like the web app.
- Later, an Android app that talks to the iOS one in both
  directions: Android camera with an iPhone viewer, and vice versa.
- Video, audio and the handshake to connect travel only over the home Wi-Fi. No
  relays, no servers, no internet.
- With the viewer locked, the audio continues and the alarm sounds.

## Out of the first version

The same as in the web app: recording, cry alerts, talking to the baby, night
vision. Talking to the web app is also out: the app and the web app are separate
worlds (Manu's decision).

## What would make it a failure

- The stream leaving the local network.
- The camera cutting out silently without the parents noticing.
- The app failing to open one night because it has expired (see "Free
  account").

## Constraints

- It is installed with Apple's free account from Xcode: the app expires after
  7 days and has to be reinstalled on each iPhone. No push notifications, no
  universal links, no capabilities that need Apple's approval (critical
  alerts, camera in the background).
- iOS doesn't let a normal app use the camera in the background: the camera
  iPhone still keeps the app in the foreground, the screen on and plugged in.
  With an app that is reliable (`isIdleTimerDisabled`), unlike Wake
  Lock in Safari.
- Android has to be able to talk to iOS: neither the protocol nor the codec can
  be Apple-only.
- Guest networks or networks with client isolation still don't work.
  Bonjour (mDNS) also needs the Wi-Fi to let multicast through, as almost
  all home ones do.

## Approaches considered

1. **Native WebRTC + Bonjour to find each other (chosen).** Google's WebRTC
   library exists compiled for iOS and for Android, with the same RTP, the
   same codecs, playback buffer, echo cancellation and quality
   adaptation. The devices find each other with Bonjour/mDNS (on Android,
   `NsdManager`), and the WebRTC handshake (SDP and candidates) goes over a
   TCP socket on the Wi-Fi itself, encrypted with the QR code's key.
2. **Apple only: Network.framework + VideoToolbox.** No dependencies, but
   Android would have to reimplement the same format by hand, and the playback
   buffer, audio and video sync and loss recovery would have to be
   written.
3. **WebRTC + Nostr relays, like the web app.** Needs internet to connect and
   adds nothing if there is no need to talk to the web app.

Manu leaned towards 1 because of Android; it is also the one I recommend.

## Design

### Pairing

- The first time, the camera creates a random 32-byte key and stores it
  in the Keychain (on Android, Keystore).
- The QR code carries `babymonitor://home#<key in base64url>`. It is read by the app's
  own scanner, or by the system camera, which opens the app through the scheme.
  "Share link" sends the same text.
- Each viewer stores the key in its Keychain. "Unpair this
  device" deletes it from that device only, as in the web app.

### Finding each other over the Wi-Fi

- The camera advertises a Bonjour service `_babymonitor._tcp`. The service
  name is the beginning of `HMAC(key, "service")` in hexadecimal: a
  viewer recognizes its camera without the network seeing the key, and two homes on
  the same Wi-Fi don't get mixed up.
- The viewer looks for that name and opens a TCP connection to the advertised port. If it doesn't
  find it within 30 s, it says so and explains what to check (same Wi-Fi, guest
  network, local network permission), without an alarm.
- iOS asks for the "local network" permission the first time
  (`NSLocalNetworkUsageDescription`, `NSBonjourServices`).

### Control channel (the handshake)

- Length-prefixed JSON messages, encrypted with AES-256-GCM.
- When the connection opens, each side sends 16 random bytes; the session
  key comes from `HKDF(key, the two random values)`, one per direction, and the
  nonce is a counter. A message that doesn't decrypt closes the connection. That way
  nobody on the Wi-Fi without the key can either talk to the camera or impersonate
  it, and the DTLS fingerprints in the SDP are protected.
- Messages: `hello` (role, device id, protocol version),
  `offer`/`answer` (SDP), `candidate`, `heartbeat` (every 2 s, with the camera's
  state: streaming, number of viewers, night mode applied),
  `night` (request to turn it on or off), `bye`.
- The channel stays open for as long as the connection lasts: it serves as a heartbeat and as a
  second sign of life apart from WebRTC.
- The format goes in [`docs/protocol.md`](../../protocol.md), which is the contract with Android. A
  protocol version that the other side doesn't understand is shown on screen
  ("Update the app on this device").

### Local network only

- WebRTC without ICE servers (no STUN or TURN).
- Each side only sends and only accepts candidates with private addresses
  (10/8, 172.16/12, 192.168/16, 169.254/16, IPv6 `fe80::/10` and `fc00::/7`).
- On connecting, the selected candidate pair is checked; if either isn't local, the
  connection is closed and it says "NOT local network only".
- Native WebRTC doesn't hide addresses behind `.local` names, so
  the network pill can always truthfully say "Local network only" (in the web app
  it sometimes said "unverified").

### Camera mode

- Back camera and mic; "Flip" switches camera without renegotiating.
- Hardware H.264 preferred; VP8 as a fallback if the other side doesn't
  accept it.
- The screen doesn't turn off (`isIdleTimerDisabled`). After 10 s without being touched it
  goes black with the status faint and lowers the screen brightness; a tap
  brings it back.
- Watches the capture: if it is interrupted (a call, another app using the camera,
  Control Center) it reopens it by itself when it can and tells the
  viewers in the heartbeat.
- Background (requested by Manu on 2026-12-05): with the camera app in
  the background or the phone locked, iOS cuts off the camera, but not the
  microphone. The camera keeps streaming sound only (`video: false` in the
  heartbeat) and the viewer says so without an alarm. To keep listening on the
  Wi-Fi with no viewers connected, it plays silence in a loop (background
  audio mode). If a call takes the microphone, the heartbeat
  says `streaming: false` and the viewer raises the alarm.
- If the iPhone gets hot (serious `thermalState`), it lowers resolution and
  frame rate before iOS cuts off the camera, and says so.
- Night mode: fewer frames per second, longer exposure and the camera's
  low-light boost when it has one. The heartbeat says what is actually
  applied.
- Several viewers at once, one WebRTC connection per viewer.

### Viewer mode

- Video, 12 s sound bars, amber halo with the noise, brightness from 100 to
  300 %, night mode, full screen: as in the web app.
- No "Tap to view": an app can play sound without a tap.
- Background: background audio mode (`UIBackgroundModes: audio`)
  with the audio session in playback. With the phone locked the audio
  continues, the heartbeat continues and the alarm sounds.
- Alarm if 8 s go by without a heartbeat, if the camera says it has stopped streaming,
  if the connection drops or if this device's audio stops for 5 s
  (audio interruption by a call). Same two-note chime every
  4 s, "Silence alarm" and the red strip.
- In addition to the alarm, a local notification with sound, in case the
  viewer is on silent or iOS has closed the app.
- Reconnects by itself: searches again over Bonjour and connects without touching anything.

### Free account

- The app reads the expiry date from its installation profile
  (`embedded.mobileprovision`) and shows it on the home screen. Two days before,
  it warns on every screen: "This app expires on <day>. Reinstall it
  from the Mac."

### Project

- `ios/` folder in this repository: Xcode project, SwiftUI, iOS 17 or
  later, Spanish and English (String Catalog, same texts as the web app).
- WebRTC with Swift Package Manager (prebuilt binary of Google's
  library, BSD license). No other dependency.
- The logic that doesn't touch the hardware (protocol, encryption, alarm, heartbeat,
  network filters, meter) goes in a separate Swift package with tests that
  run without an iPhone.
- `android/` later, with [`docs/protocol.md`](../../protocol.md) as the contract.

## Claude's decisions (not Manu's)

- Bonjour instead of relays: with the app, the internet is no longer needed for anything.
- Hand-rolled control channel encryption with AES-GCM rather than TLS with a
  pre-shared key: Android has no reliable TLS-PSK, and this way the same code works on
  both.
- Our own control channel over TCP instead of the WebRTC data channel: it is
  needed before WebRTC exists and serves as a second sign of life.
- iOS first; Android afterwards, on the same protocol.
- Build order: first a minimal test between two iPhones
  (Bonjour + encrypted channel + WebRTC with audio and video), because everything
  depends on it; then the viewer in the background, which is the reason for
  the app.

## Risks, from most to least likely

1. The app expires after 7 days and one night it doesn't open. Mitigation: a warning in the
   app; even so, it depends on someone reinstalling it.
2. H.264 between iOS's and Android's WebRTC doesn't work on some
   phones (different profiles). Mitigation: VP8 as a fallback.
3. iOS suspends the locked viewer despite the audio mode (for example,
   if the audio session is left inactive after a call). Mitigation:
   reactivate the session when the interruption ends, local notification; to be
   checked on a real iPhone.
4. The home Wi-Fi doesn't let mDNS through between devices. Mitigation: the
   30 s message; no alternative without internet.
5. Heat and battery of the camera phone all night (same risk as the web app,
   with more control: `thermalState`).
6. Poor image in the dark: a dim light is still needed.

## Disclaimer

It is a home-made aid, not a certified safety device.
