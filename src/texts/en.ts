// UI text in English. This dictionary is the base: its keys define `TextKey`, and the Spanish one
// (src/texts/es.ts) must have exactly the same keys (the compiler enforces it) and the same {placeholders}
// (tests/texts.test.ts checks them). Texts with {placeholders} are filled in with fill().
//
// Style: natural English, not a word-for-word rendering of the Spanish, and of roughly the same length:
// the home cards, the pills and the buttons must fit in 320 px.
//
// Glossary (every new text follows it):
// - The device that stays with the baby: "the camera". The one that watches: "the viewer", "viewers".
// - Any device: "device", never "phone". "App"; "page" where the Spanish says «página».
// - What the camera does: "streams", "live", "streaming". Nothing is recorded: "record" only in the
//   negative ("never recorded", "nothing is recorded or stored").
// - "Pair", "pairing", "Unpair this device". "Wi-Fi", spelt like that.
// - Sentence case in titles and buttons ("Add viewer", "How it works"). No exclamation marks.
// - Errors and states impersonal, never in the first person: "Couldn’t start the camera", "Camera not
//   found", "Looking for the camera…". Sober product tone, no jargon ("stream" as a verb is fine; "LAN"
//   only in the diagnostic lines).
// - Full sentences end with a full stop; titles, buttons, pills and card descriptions don't. Quotes “…”.
export const en = {
  'title': 'Nana',
  'home tagline': 'Live video and sound. Never recorded, never off your Wi-Fi.',
  'camera button': 'Camera',
  'viewer button': 'Viewer',
  'viewer description': 'Watch and listen live',
  'viewer description unpaired': 'Scan the camera’s QR code first',
  'camera description': 'Stays with the baby and streams',
  'qr button': 'Add viewer',
  'unpair button': 'Unpair this device',
  'steps name': 'Getting started',
  'step 1': 'Leave one device with the baby and tap “Camera”.',
  'step 2': 'With the other device, scan the QR code that appears.',
  'step 3': 'Both on the same Wi-Fi; the camera plugged in.',
  'help link': 'How it works',
  'help title': 'How it works',
  'help camera':
    'The camera is the device that stays with the baby: plugged in, with this page open. The screen dims by itself and streaming continues; don’t lock it or switch apps.',
  'help viewer': 'Viewers watch and listen live. To add one, scan the QR code from “Add viewer” or share the link.',
  'help alarm': 'If the signal or the sound is lost, the viewer turns red and an alert sounds. Keep its page open too.',
  // Not "nothing is stored": the device does keep the pairing code (see 'privacy device').
  'help network':
    'Video and sound are never recorded or stored: they travel encrypted, directly between your devices over your Wi-Fi. The internet is only used for them to find each other.',
  // Before using the app (home, and the viewer before the tap) and in the help sheet.
  'aid notice': 'This is an aid, not a medical device: it doesn’t replace adult supervision.',
  'privacy link': 'Privacy',
  // A link (not a button): it goes to the landing page, which also covers the iPhone app.
  'about link': 'About',
  'privacy title': 'Privacy',
  // Each row is a public promise, checked against the code (src/house.ts, src/viewer/comforts.ts,
  // src/lan-connection.ts, src/link.ts and what Trystero 0.27.0 stores in IndexedDB). If the code
  // changes, change this too.
  'privacy nothing': 'Video and sound are never recorded or stored. No accounts, no cookies, no analytics and no ads.',
  'privacy device':
    'This device only keeps the pairing code and the brightness setting. “Unpair this device” deletes the code.',
  'privacy network':
    'Video and sound travel encrypted, directly between your devices over your Wi-Fi. The app rejects any route that leaves the local network.',
  'privacy servers':
    'For the devices to find each other, encrypted pairing messages pass through public third-party servers. Those servers, and the host of this page, see your IP address, like any website. They receive no video or sound.',
  'home unpaired':
    'This device isn’t paired yet. Tap “Camera” on the device that stays with the baby and scan its QR code with this one.',
  'pair title': 'Pair this device',
  'pair paste': 'Got the link? Paste it here',
  'pair button': 'Pair',
  'pair invalid': 'That link isn’t valid. Copy it again from “Add viewer”.',
  'back': 'Back',
  'cancel': 'Cancel',
  'close': 'Close',
  'unpair title': 'Unpair this device?',
  'unpair confirm': 'This device will forget the pairing. The other devices stay paired with each other.',
  'unpair note':
    'To watch again, scan the camera’s QR code again. If you tap “Camera”, a new pairing is created and the viewers have to be added again.',
  'unpair confirm button': 'Unpair',
  // Only the faint text on the dimmed screen; awake, it is two pills ("Streaming" and "Viewers: {n}").
  'camera status': 'Streaming · Viewers: {n}',
  'camera starting': 'Starting the camera…',
  'camera streaming': 'Streaming',
  'camera viewers': 'Viewers: {n}',
  'camera stopped': 'Stopped',
  'camera duplicate': 'Another camera is already streaming with the same QR code.',
  'switch camera button': 'Switch camera',
  'action flip': 'Flip',
  'action night': 'Night',
  'action add': 'Add',
  'camera dimmed': 'The screen dims by itself after 10 s; streaming continues.',
  'technical details': 'Technical details',
  'qr title': 'Add viewer',
  'qr copy': 'Copy link',
  'qr copied': 'Link copied',
  'qr link': 'Link for the viewer',
  'qr copy manually': 'Couldn’t copy. Press and hold the link to copy it.',
  'qr warning': 'Anyone with this link who is on your Wi-Fi can watch and listen to the stream.',
  'qr scan': 'Scan it with the other device’s camera.',
  'no wake lock': 'This browser can’t keep the screen on. Turn off Auto-Lock in Settings.',
  'viewer start': 'Tap to view',
  'viewer start help': 'The browser needs a tap to turn on the sound.',
  // Before the first tap, instead of 'viewer start help' (with 'aid notice', three lines don't fit).
  'viewer start notice': 'A tap turns on the sound, and the alarm if the signal is lost.',
  'viewer searching': 'Looking for the camera…',
  'viewer live': 'Live',
  'viewer no signal': 'No signal',
  'viewer full screen': 'Full screen',
  'viewer exit full screen': 'Exit full screen',
  'alarm silenced': 'Alarm silenced',
  'reason no-beat': 'The camera isn’t responding',
  'reason camera-stopped': 'The camera has stopped streaming',
  'reason camera-left': 'The camera has disconnected',
  'reason sound-stopped': 'The sound has stopped on this device',
  'viewer no sound': 'No sound on this device · retrying…',
  'alarm button': 'Silence alarm',
  'long search':
    'Camera not found. Check that the camera device is on with this page open, that there is an internet connection and that both devices are on the same Wi-Fi (guest networks aren’t supported).',
  // Why the camera couldn't start, by getUserMedia error name (src/camera/capture.ts): what happened, in plain
  // words, and what to do. The error's technical name only goes in "Technical details" ('diag capture error').
  NotAllowedError: 'Camera or microphone access denied. Allow it in Settings > Safari > Camera and Microphone, then reload the page.',
  NotFoundError: 'No camera or microphone found on this device. Use another device as the camera.',
  NotReadableError: 'Another app is using the camera. Close it and try again.',
  NotSupportedError: 'This browser can’t use the camera. Open the page in Safari or Chrome.',
  OverconstrainedError: 'This device’s camera can’t start with the settings it needs. Try again or use another device.',
  SecurityError: 'The camera is blocked on this page. Open it directly in Safari or Chrome, not inside another app.',
  AbortError: 'Something interrupted the camera while it was starting. Try again.',
  'other capture error': 'Couldn’t start the camera. Try again or reload the page.',
  'try again': 'Try again',
  'peer-connect-failed':
    'Couldn’t connect directly to the other device. Check that both are on the same Wi-Fi; guest networks aren’t supported.',
  'relay-failed': 'Couldn’t reach the pairing service. Check the internet connection.',
  'decrypt-failed': 'The pairing doesn’t match. Scan the QR code again.',
  'other connection error': 'Connection error. Check the Wi-Fi and try again.',
  'diag lan': 'Route: {local} → {remote} · LAN only',
  'diag no lan': 'Route: {local} → {remote} · NOT LAN only',
  'diag unverified': 'Route: {local} → {remote} · unverified',
  'network local': 'Local network only',
  'network outside': 'Outside the local network',
  'network unverified': 'Network unverified',
  'sound': 'Sound',
  'noise level': 'Noise level',
  'brightness': 'Brightness',
  'night button': 'Night mode',
  'night on': 'Night mode: on',
  'night off': 'Night mode: off',
  'night unsupported': 'The camera doesn’t support night mode.',
  'night unsupported camera': 'This device doesn’t support night mode.',
  'camera controls': 'Camera controls: {list}',
  'controls none': 'none',
  // The "Capture: …" line in "Technical details" (src/camera/capturediag.ts): technical output, in pieces.
  'diag capture': 'Capture: t={t} s',
  'diag preview paused': 'preview paused ({n})',
  'diag preview playing': 'preview playing ({n})',
  'diag track video': 'video',
  'diag track audio': 'audio',
  'diag no track': 'no {track}',
  'diag muted': 'muted',
  'diag disabled': 'disabled',
  'diag watchdog ok': 'watchdog OK',
  'diag watchdog stopped': 'watchdog STOPPED',
  'diag restarts': 'restarts {n}',
  'diag last': 'last: {reason}',
  'diag error': 'error {name}',
  'diag capture error': 'Capture error: {name}',
  'diag background': 'in background',
  'restart missing track': 'missing a track',
  'restart track ended': 'track ended',
  'restart track muted': 'track muted',
  'restart no new frames': 'no new frames',
} as const satisfies Record<string, string>
// The keys: the English ones; the Spanish dictionary must have exactly these.
export type TextKey = keyof typeof en
