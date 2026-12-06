# Android

Nana Baby Monitor's Android app. For now there's only its **core** (`core`): the native app protocol
(`docs/protocol.md`), the encrypted control channel over TCP, and the whole camera and viewer except
what belongs to Android (screens, WebRTC, Bonjour). It's pure Kotlin, so it builds and tests on any
computer with a JDK, without the Android SDK, an emulator or a phone. The app (screens, WebRTC,
`NsdManager`) will go in a separate `app` module.

It speaks the same protocol as the iPhone app, byte for byte: both check the shared test vectors
(`docs/protocol-vectors.json`), and an Android camera works with an iPhone viewer and the other way round.

## Running the tests

A JDK 17 or later (Android Studio's works). Gradle downloads itself.

```sh
cd android
./gradlew test        # on Windows: gradlew.bat test
```

CI runs them on every push and pull request (`.github/workflows/ci.yml`).

## What's in `core`

Package `com.dobratechlabs.babymonitor.core`, in `core/src/main/kotlin/`. Each file mirrors its
counterpart in `ios/BabyMonitorKit` where there is one.

| File | What it is | iOS counterpart |
|---|---|---|
| `Protocol.kt` | The protocol's values and why a channel closes | `ControlChannel.swift`, `Message.swift` |
| `HouseKey.kt` | The house key, its Bonjour service name, and the QR link | `HouseKey.swift` |
| `SessionCrypto.kt` | Session keys (HKDF-SHA256), AES-256-GCM with a counter per direction, frames | `SessionCrypto.swift` |
| `Messages.kt` | The control channel messages: strict reading, canonical writing | `Message.swift` |
| `ChannelSession.kt` | One side of a channel without the network: preamble, keys, queue, messages | `ControlChannel.swift` |
| `ControlChannel.kt` | The channel over a real TCP socket, with its deadline; `CameraListener` accepts them | `ControlChannel.swift`, `Bonjour.swift` |
| `LocalNetwork.kt` | Local network only: addresses, candidates, SDP cleaning, the route WebRTC picked | `LocalNetwork.swift`, `PeerLink.swift` |
| `SignalWatch.kt` | The viewer's signal from the heartbeats, and the alarm latch | `SignalWatch.swift` |
| `Rtc.kt` | WebRTC as the engines see it: the interfaces the app implements | `PeerLink.swift` |
| `ViewerEngine.kt` | The whole viewer without a screen: connects, answers the offer, watches the heartbeats, raises the alarm, searches again | `ViewerController.swift` |
| `CameraEngine.kt` | The whole camera without a screen: listens, offers to each viewer, heartbeats, passes on night mode, lullaby and photo requests | `CameraController.swift` |

What's missing goes in the `app` module, which needs the Android SDK:

- Bonjour with `NsdManager`: the camera registers `_babymonitor._tcp` as `HouseKey.serviceName` on
  `CameraState.port` and reports the registered name to `CameraEngine.advertised` (a renamed service
  means another camera has the same QR code); the viewer discovers and resolves services and passes them
  to `ViewerEngine.serviceFound`, which ignores other houses.
- WebRTC: implement `CameraRtcFactory` and `ViewerRtcFactory` with the library (Unified Plan, no ICE
  servers, no TCP candidates, the `camera` media stream; `docs/protocol.md`, "WebRTC").
- Capture, microphone, night mode and lullabies, reported with `CameraEngine.update`.
- Store the house key in the Keystore, on the device only; read the QR code (`PairingLink.key`).
- Screens, English texts with a Spanish translation, sound and the alarm.

The TCP channel only dials numeric local addresses (or loopback, for tests), never a name, and the
camera only accepts connections from the local network.

## How it's been checked

- **Shared vectors** (`VectorTest`): all of them. House keys, links, session keys, sealed frames, a
  whole connection in both directions byte for byte, every message in canonical form, how malformed
  messages read, local addresses and candidates. The iOS kit checks the same file.
- **Against the iOS kit, live**: once, by hand, on one Mac over `127.0.0.1`: a Kotlin `CameraEngine`
  with a `BabyMonitorKit` viewer, and a `BabyMonitorKit` camera with a Kotlin `ViewerEngine`. Hello,
  offer, answer, candidates both ways, heartbeats, night mode, lullaby, photo and bye all went through.
  That run isn't in the repository: it needs both toolchains and two processes.
- **Real sockets** (`ControlChannelTest`): same house, another house, the 10 s deadline, a server that
  isn't a camera, nothing after close.
- **The camera and the viewer against each other** (`EndToEndTest`): real TCP and a fake WebRTC wire.
  Going live, night mode, lullaby, photo, candidate filtering, the camera stopping and coming back, no
  microphone, no heartbeats, viewer count, version mismatches in both directions, a renamed service.

**Not checked:** none of this has run on Android, in an emulator or on a phone; only on a computer's
JVM. Encryption uses `javax.crypto` and the network `java.net`, which exist in both places.

## Decisions taken here

- **Package `com.dobratechlabs.babymonitor`**, like the iOS app's bundle identifier. The application
  ID is decided with the `app` module, and can't be changed after publishing.
- **One dependency: `kotlinx-serialization-json`** (JetBrains), only to parse JSON: the JVM has none,
  and Android's `org.json` isn't the one the tests can use. Field types are checked by hand; messages
  are written by hand in canonical form.
- **Gradle 9.9.3 and Kotlin 2.5.0**, pinned in `gradle/wrapper/gradle-wrapper.properties` and
  `gradle/libs.versions.toml`.

## To decide before the `app` module

- **WebRTC library.** Google no longer publishes its own for Android. The two that are maintained
  (`io.github.webrtc-sdk:android` and `io.getstream:stream-webrtc-android`) carry their own changes on
  top of libwebrtc; both have the same API (`org.webrtc`), so switching is one line. The iPhone app
  uses unmodified binaries ([stasel/WebRTC](https://github.com/stasel/WebRTC)).
- **Reading the QR code.** Android has no built-in reader: a library (ZXing, or Google Play's scanner),
  or, for now, pasting the link.
- **Minimum Android version.**
