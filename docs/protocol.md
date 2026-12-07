# Native app protocol (version 1)

The contract between camera and viewer, whether iOS or Android. It's implemented
in `ios/BabyMonitorKit` (Swift) and `android/core` (Kotlin), and both check the
same test vectors (`docs/protocol-vectors.json`, see "Test vectors" below). The
web app doesn't speak this protocol.

## House key and QR code

- 32 random bytes the camera creates the first time.
- The QR code and the share link: `babymonitor://home#<key>`, with the key in
  unpadded base64url (43 characters).
- Each device stores it in its secure storage (Keychain, Keystore), on that
  device only.

## Discovery: Bonjour / DNS-SD

- Service type: `_babymonitor._tcp`, domain `local.`.
- Service name: `bm-` followed by the first 8 bytes of
  `HMAC-SHA256(key, "service")` in lowercase hex (19 characters in total).
- The camera advertises and listens on any TCP port. The viewer browses for the
  service by its exact name and connects over TCP.
- If Bonjour renames the camera's service (`bm-… (2)`), there is already
  another camera with the same key: the camera says so on screen.
- Never over cellular data.

## Control channel

### Preamble (unencrypted)

On opening the connection, each side sends 20 bytes: `BMN1` in ASCII and 16
fresh random bytes (its "nonce"). Any other value in the first 4 bytes, or a
nonce equal to its own, closes the connection.

### Session keys

```
salt      = viewer nonce ‖ camera nonce
c→v       = HKDF-SHA256(ikm = key, salt, info = "bm1 camera-to-viewer", 32 bytes)
v→c       = HKDF-SHA256(ikm = key, salt, info = "bm1 viewer-to-camera", 32 bytes)
```

Each side encrypts with the key for its own direction and decrypts with the
other one.

### Messages

- On the wire: a 4-byte big-endian length, then `AES-256-GCM(message)` as the
  ciphertext followed by the 16-byte tag. Maximum 1 MiB.
- 12-byte nonce: 4 zero bytes and an 8-byte big-endian counter, which starts at
  0 in each direction and goes up with every message. It is not sent on the
  wire.
- A message that doesn't decrypt closes the connection (different key,
  replayed, or out of order).
- If no message that decrypts arrives within 10 s, the connection is closed.

### Content

UTF-8 JSON with the type in `t`. An unknown type is ignored; a missing field or
one of the wrong type causes that message to be ignored (it has decrypted, so it
isn't an attack: it's a bug, or a newer version). Unknown fields are ignored.

- Optional fields may be missing or `null`; both mean absent.
- Integers are JSON numbers with an integer value (`1` and `1.0` are the same);
  `line` fits in 32 bits.
- Booleans are `true`/`false`, never `0`/`1` or strings.
- Messages are written in canonical form: keys sorted, no whitespace, slashes
  not escaped (`\/`), non-ASCII as UTF-8. Readers accept any valid JSON; the
  canonical form only lets the vectors pin the exact bytes.

| `t` | Sent by | Fields | Purpose |
|---|---|---|---|
| `hello` | both, on connecting | `role` (`camera`/`viewer`), `id` (string, the same on every connection), `v` (integer, `1`) | Introduce itself. A different `v` → "Update the app" and the connection closes. |
| `offer` | camera | `sdp` | WebRTC offer, after receiving the viewer's `hello`. |
| `answer` | viewer | `sdp` | WebRTC answer. |
| `candidate` | both | `sdp` (`candidate:…` line), `mid` (string, optional), `line` (integer) | ICE candidate. |
| `heartbeat` | camera, every 2 s | `streaming` (bool: sound is coming through), `video` (bool, optional, `true` if missing: video is coming through), `viewers` (integer), `night` (bool, as applied), `reason` (string, optional: human text in the camera's language), `cause` (string, optional: why there's no sound or no picture, as a code; see below), `lullaby` (string, optional: what's playing), `battery` (integer 0–100, optional), `charging` (bool, optional), `thermal` (string, optional; see "Camera telemetry") | Camera status. No video but streaming (app in the background, camera busy): the viewer hears and says so, without an alarm. |
| `night` | viewer | `on` (bool) | Request night mode; the latest request wins, including the camera's own. The camera replies with a `heartbeat`. If `night` doesn't match after 6 s, the viewer says the camera doesn't support it. |
| `lullaby` | viewer | `id` (string, optional: `brahms`, `twinkle`, `moonlight`, `noise`; without `id`, stop) | Play it on the camera, on a loop, for up to 30 min. The latest request wins; the camera can also stop it. An unknown `id` is ignored. The camera replies with a `heartbeat`. |
| `photo` | both | `jpg` (base64 string, camera only) | Without `jpg`, the viewer asks for a small photo (longest side ≤ 480 px); the camera replies with one if it has video. For the viewer's Live Activity, every 10 s: with the phone locked the viewer can't decode video. |
| `bye` | both | — | Leaving on purpose. |

The heartbeat's `cause` is a stable code; viewers show it in their own
language. `reason` is the same explanation as free text in the camera's
language, kept as a fallback for viewers that don't know the code. A viewer
must tolerate an unknown `cause`: it shows `reason`, and without `reason`, a
generic text. A camera sends `cause` and `reason` together.

| `cause` | Meaning |
|---|---|
| `background` | The camera app is in the background or the phone is locked. |
| `camera-in-use` | Another app is using the camera. |
| `split-view` | The camera app is sharing the screen with another app. |
| `overheated` | The phone is too hot to use the camera. |
| `camera-interrupted` | Another interruption stopped the camera. |
| `camera-denied` | The app isn't allowed to use the camera. |
| `no-camera` | The device has no camera. |
| `camera-unavailable` | The camera couldn't be opened. |
| `camera-failed` | The camera failed while running; it's being reopened. |
| `microphone-interrupted` | A call or another app has the microphone. |

### Camera telemetry

The camera phone runs all night, so the heartbeat also says how it's holding
up, for the viewer to warn the parent in time. All three fields are optional:
a missing (or `null`) field means unknown, and older peers ignore them.

- `battery`: the camera's battery level, an integer from 0 to 100. Any other
  number is malformed. Missing when the camera can't read it.
- `charging`: `true` while plugged in, charging or full.
- `thermal`: how hot the phone is, as a code. A viewer must tolerate an unknown
  code and treat it as unknown.

| `thermal` | Meaning |
|---|---|
| `nominal` | Normal. |
| `fair` | Slightly warm. Nothing to do. |
| `serious` | Hot: the phone is slowing down. The viewer warns. |
| `critical` | Very hot: the camera may stop any moment. The viewer warns. |

Viewers warn when the battery is at 20 % or less and not charging, and when
`thermal` is `serious` or `critical`. Notifications go out once until the
condition clears.

## WebRTC

- Unified Plan, no ICE servers, no TCP candidates.
- The camera sends video (`sendonly`) and audio (`sendrecv`) in a `camera`
  stream. The viewer receives both and puts its voice on the audio
  (`sendrecv`), muted except while talking to the baby. If the camera offers
  the audio as `sendonly`, the viewer can't talk.
- Video: H.264 preferred, otherwise VP8. Audio: Opus.
- Video arrives already rotated: the viewer removes the
  `urn:3gpp:video-orientation` (CVO) extension from the offer, so the camera
  rotates each frame before sending it instead of signalling the rotation.
- Only `typ host` candidates with a local address are sent or accepted:
  10/8, 172.16/12, 192.168/16, 169.254/16, `fe80::/10`, `fc00::/7`, or a
  `.local` name.

## Signal

- The viewer considers the signal lost if 8 s pass without a `heartbeat`, if
  `streaming` is false (no microphone: a call or another app), or if the
  channel closes. Without heartbeat or without channel, it also closes
  whatever it has open and starts searching again.

## Test vectors

`docs/protocol-vectors.json` holds, from fixed inputs: house keys with their
base64url, link and service name; valid and invalid links; session keys; sealed
messages and their frames (counters up to 2^32, so all 8 bytes count); a whole
connection in both directions, byte for byte; every message type in canonical
form; how other texts read (`malformed`, `ignored`, or their canonical form);
and which addresses and candidates are local.

It's written by the reference implementation in `scripts/protocol/`
(TypeScript, WebCrypto): `npm run protocol:vectors` after changing it, and
`npm test` checks that the file matches. The iOS kit
(`ios/BabyMonitorKit/Tests/BabyMonitorKitTests/VectorTests.swift`) and the
Android core (`android/core/src/test/.../VectorTest.kt`) both check every
vector, so a change to the protocol changes the three together.
