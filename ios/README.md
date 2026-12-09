# Native iOS app

The same idea as the web app, without the internet: the camera advertises itself over Bonjour on
the home Wi-Fi, the handshake is encrypted with the QR code's key, and video and sound travel over
WebRTC directly between the devices. It doesn't talk to the web app.
Design: `docs/superpowers/specs/2026-12-05-native-app-design.md`. Protocol
(the contract with the Android app, `android/`): `docs/protocol.md`, with test vectors that both
apps check (`docs/protocol-vectors.json`).

The UI is in English, with a Spanish translation: `BabyMonitor/Localizable.xcstrings`,
`BabyMonitorWidget/Localizable.xcstrings` and, for the permission prompts and the app name,
`BabyMonitor/InfoPlist.xcstrings`.

## How it's used

There's no home screen: the app opens in the last mode used and, the first time, as a camera with
its QR code in a half-height sheet (swipe it down; the `Pair` button, with the QR icon, brings it
back). To watch, open the app on another phone and point its camera at that QR code: when it sees
it, it switches on its own to being a viewer of that camera (scanning it with the iPhone's Camera
app works too). A camera with viewers connected ignores QR codes. The `•••` menu at the top right
has everything else: share the link, paste a link (for testing), watch the previous camera again,
use the phone as a camera, or forget the watched camera. Each phone keeps its own camera key
separate from the key of the camera it watches, so going from viewer to camera never streams with
someone else's QR code.

## Status

The viewer has a row at the bottom: Night, Lullaby (it plays on the camera: three music-box
lullabies or white noise, for up to 30 min; you pick by swiping, like the modes in the Camera app),
Talk (press and hold, like a walkie-talkie: it vibrates on press and on release, and meanwhile
mutes the baby on your phone), Photo and Video (of what comes in, to the Photos app). The picture
fills the screen, with no bars, when both phones are held the same way; with the camera sideways
and the viewer upright (or the other way round) it's shown whole, with black bars, and turning the
viewer's phone fills the screen. When you leave the app, the picture carries on in a floating
window (Picture in Picture, like a Safari video, but without a player's buttons: an X to close it
and the button to come back), upright or sideways like the camera, with "No signal" in red if the
signal is lost. While
watching, there's a Live Activity on the Lock Screen and in the Dynamic Island: the status, a
snapshot from the camera that refreshes every 10 s, and Night and Lullaby buttons (play/stop and
next) that work without opening the app. The extension (`BabyMonitorWidget/`) shares `Shared/`
with the app, and the App Group folder `group.com.dobratechlabs.babymonitor`. A camera with no
viewers shows a QR viewfinder: put another camera's QR code there to switch to watching it.

Done: camera → viewer with video, sound, QR code, heartbeats, an on-screen "No signal" and
automatic reconnection; night mode (long exposure and more brightness on the camera, requested
from either side); and the camera can go to the background or be locked: the sound continues,
without the picture (iOS doesn't allow using the camera then), and the viewer says so without
raising the alarm. A call that takes the camera's microphone does trigger "No signal". The viewer
keeps listening with the screen locked; if it loses the signal it plays the web app's chime (with
"Silence Alarm") and, if it isn't on screen, sends a notification. If iOS suspends or closes it, a
scheduled notification that keeps being postponed fires on its own after 30 s.

To do: sound level bars, viewer brightness, expiry warning. Everything still needs testing on two
real devices.

## Installing on an iPhone (free account)

1. Connect the iPhone to the Mac with a cable, unlock it, and trust the Mac.
2. Open `ios/BabyMonitor.xcodeproj` in Xcode, choose the iPhone at the top and press ▶︎. Xcode
   creates the provisioning profile with your Apple ID.
3. The first time, on the iPhone: Settings › General › VPN & Device Management › your Apple ID ›
   Trust. And turn on Developer Mode if asked (Settings › Privacy & Security).
4. The app expires after 7 days: repeat step 2 on each iPhone.

## Development

```sh
cd ios/BabyMonitorKit && swift test   # protocol, shared vectors, encryption, local network, channel over localhost
```

The simulator has no camera: it's useful for the viewer and the screens. Real testing needs two
devices on the same Wi-Fi.

`BabyMonitorKit` (a Swift package) has everything that doesn't touch the camera or WebRTC;
`BabyMonitor/` is the app (SwiftUI + WebRTC from
[stasel/WebRTC](https://github.com/stasel/WebRTC), BSD license).

To publish on the App Store, see `AppStore/listing.md`.
