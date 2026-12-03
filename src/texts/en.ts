// Textos de la interfaz en inglés: las mismas claves que src/texts/es.ts (si falta o sobra una, no compila)
// y los mismos {marcadores} (lo comprueba tests/texts.test.ts). Inglés natural, no palabra por palabra, y
// de la misma longitud aproximada: las tarjetas del inicio, las píldoras y los botones caben en 320 px.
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
import type { TextKey } from './es'

export const en: Record<TextKey, string> = {
  'título': 'Baby monitor',
  'inicio lema': 'Live video and sound. Never recorded, and they never leave your Wi-Fi.',
  'botón cámara': 'Camera',
  'botón ver': 'Viewer',
  'ver descripción': 'Watch and listen live',
  'ver descripción sin vincular': 'Scan the camera’s QR code first',
  'cámara descripción': 'Stays with the baby and streams',
  'botón qr': 'Add viewer',
  'botón desvincular': 'Unpair this device',
  'pasos nombre': 'Getting started',
  'paso 1': 'Leave one device with the baby and tap “Camera”.',
  'paso 2': 'With the other device, scan the QR code that appears.',
  'paso 3': 'Both on the same Wi-Fi; the camera plugged in.',
  'ayuda enlace': 'How it works',
  'ayuda título': 'How it works',
  'ayuda cámara':
    'The camera is the device that stays with the baby: plugged in, with this page open. The screen dims by itself and streaming continues; don’t lock it or switch apps.',
  'ayuda ver': 'Viewers watch and listen live. To add one, scan the QR code from “Add viewer” or send it the link.',
  'ayuda alarma': 'If the signal or the sound is lost, the viewer turns red and an alert sounds. Keep its page open too.',
  'ayuda red':
    'Video and sound are never recorded or stored: they travel encrypted, directly between your devices over your Wi-Fi. The internet is only used for them to find each other.',
  'aviso apoyo': 'This is an aid, not a medical device: it doesn’t replace adult supervision.',
  'privacidad enlace': 'Privacy',
  'privacidad título': 'Privacy',
  'privacidad nada': 'Video and sound are never recorded or stored. No accounts, no cookies, no analytics and no ads.',
  'privacidad dispositivo':
    'This device only keeps the pairing code, the brightness and an anonymous connection key. “Unpair this device” deletes the code. To delete everything, clear this page’s data in your browser.',
  'privacidad red':
    'Video and sound travel encrypted, directly between your devices over your Wi-Fi. The app rejects any route that leaves the local network.',
  'privacidad servidores':
    'For the devices to find each other, encrypted pairing messages pass through public third-party servers. Those servers, and the host of this page, see your IP address, like any website. They receive no video or sound.',
  'inicio sin vincular':
    'This device isn’t paired yet. Tap “Camera” on the device that stays with the baby and scan its QR code with this one.',
  'vincular título': 'Pair this device',
  'vincular pegar': 'Got the link? Paste it here',
  'vincular botón': 'Pair',
  'vincular no vale': 'That link isn’t valid. Copy it again from “Add viewer”.',
  volver: 'Back',
  cancelar: 'Cancel',
  cerrar: 'Close',
  'desvincular título': 'Unpair this device?',
  'desvincular confirmar': 'This device will forget the pairing. The other devices stay paired with each other.',
  'desvincular nota':
    'To watch again, scan the camera’s QR code again. If you tap “Camera”, a new pairing is created and the viewers have to be added again.',
  'desvincular botón': 'Unpair',
  'cámara estado': 'Streaming · Viewers: {n}',
  'cámara iniciando': 'Starting the camera…',
  'cámara emitiendo': 'Streaming',
  'cámara viendo': 'Viewers: {n}',
  'cámara parada': 'Stopped',
  'cámara duplicada': 'Another camera is already streaming with the same QR code.',
  'botón cambiar cámara': 'Switch camera',
  'acción girar': 'Flip',
  'acción noche': 'Night',
  'acción añadir': 'Add',
  'cámara atenuado': 'The screen dims by itself after 10 s; streaming continues.',
  'detalles técnicos': 'Technical details',
  'qr título': 'Add viewer',
  'qr copiar': 'Copy link',
  'qr copiado': 'Link copied',
  'qr enlace': 'Link for the viewer',
  'qr copiar a mano': 'Couldn’t copy. Press and hold the link to copy it.',
  'qr aviso': 'Anyone with this link who is on your Wi-Fi can watch and listen to the stream.',
  'qr escanear': 'Scan it with the other device’s camera.',
  'sin wake lock': 'This browser can’t keep the screen on. Turn off Auto-Lock in Settings.',
  'ver inicio': 'Tap to view',
  'ver inicio ayuda': 'The browser needs a tap to turn on the sound.',
  'ver inicio aviso': 'A tap turns on the sound, and the alarm if the signal is lost.',
  'ver buscando': 'Looking for the camera…',
  'ver directo': 'Live',
  'ver sin señal': 'No signal',
  'ver pantalla completa': 'Full screen',
  'ver salir pantalla completa': 'Exit full screen',
  'alarma silenciada': 'Alarm silenced',
  'motivo sin-latido': 'The camera isn’t responding',
  'motivo camara-parada': 'The camera has stopped streaming',
  'motivo camara-salio': 'The camera has disconnected',
  'motivo sonido-parado': 'The sound has stopped on this device',
  'ver sin sonido': 'No sound on this device · retrying…',
  'botón alarma': 'Silence alarm',
  'búsqueda larga':
    'Camera not found. Check that the camera device is on with this page open, that there is an internet connection and that both devices are on the same Wi-Fi (guest networks aren’t supported).',
  NotAllowedError: 'Camera or microphone access denied. Allow it in Settings > Safari > Camera and Microphone, then reload the page.',
  NotFoundError: 'No camera or microphone found on this device.',
  NotReadableError: 'Another app is using the camera. Close it and reload the page.',
  'otro error de captura': 'Couldn’t start the camera: {name}',
  'peer-connect-failed':
    'Couldn’t connect directly to the other device. Check that both are on the same Wi-Fi; guest networks aren’t supported.',
  'relay-failed': 'Couldn’t reach the pairing service. Check the internet connection.',
  'decrypt-failed': 'The pairing doesn’t match. Scan the QR code again.',
  'otro error de conexión': 'Connection error. Check the Wi-Fi and try again.',
  'diag lan': 'Route: {local} → {remote} · LAN only',
  'diag no lan': 'Route: {local} → {remote} · NOT LAN only',
  'diag sin comprobar': 'Route: {local} → {remote} · unverified',
  'red local': 'Local network only',
  'red fuera': 'Outside the local network',
  'red sin comprobar': 'Network unverified',
  sonido: 'Sound',
  'nivel de ruido': 'Noise level',
  brillo: 'Brightness',
  'botón noche': 'Night mode',
  'noche activado': 'Night mode: on',
  'noche desactivado': 'Night mode: off',
  'noche no admitido': 'The camera doesn’t support night mode.',
  'noche no admitido cámara': 'This device doesn’t support night mode.',
  'controles cámara': 'Camera controls: {lista}',
  'controles ninguno': 'none',
  'diag captura': 'Capture: t={t} s',
  'diag vista previa en pausa': 'preview paused ({n})',
  'diag vista previa reproduciendo': 'preview playing ({n})',
  'diag pista vídeo': 'video',
  'diag pista audio': 'audio',
  'diag sin pista': 'no {pista}',
  'diag silenciada': 'muted',
  'diag desactivada': 'disabled',
  'diag vigilante ok': 'watchdog OK',
  'diag vigilante parado': 'watchdog STOPPED',
  'diag reinicios': 'restarts {n}',
  'diag último': 'last: {motivo}',
  'diag error': 'error {nombre}',
  'diag segundo plano': 'in background',
  'reinicio falta una pista': 'missing a track',
  'reinicio pista terminada': 'track ended',
  'reinicio pista silenciada': 'track muted',
  'reinicio sin avance de imagen': 'no new frames',
}
