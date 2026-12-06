// Textos de la página de presentación en inglés: las mismas claves que ./es.ts (si falta o sobra una, no
// compila). Sigue el glosario de src/texts/en.ts: "camera", "viewer", "device" (never "phone"; "iPhone" is
// the product name), "streams", "live", "pair", "Wi-Fi", "app"; sentence case, no exclamation marks, quotes “…”.
import type { LandingKey } from './es'

export const en: Record<LandingKey, string> = {
  'meta título': 'Baby monitor: live video and sound that stay on your Wi-Fi',
  'meta descripción':
    'Use the devices you already own as a baby monitor. Live, encrypted video and sound, never recorded and never off your Wi-Fi. No accounts and nothing to install.',

  'nav nombre': 'Sections',
  'nav cómo': 'How it works',
  'nav privacidad': 'Privacy',
  'nav versiones': 'iPhone app',
  'nav abrir': 'Open the web version',
  'otro idioma': 'Español',
  'otro idioma aviso': 'Esta página está disponible en español.',
  'otro idioma ir': 'Leer en español',

  'portada antetítulo': 'Private · Local · No accounts',
  'portada título': 'The baby monitor that never leaves your Wi-Fi',
  'portada texto':
    'Leave one device with the baby and watch and listen live from another. Video and sound travel encrypted, directly between your devices: never recorded, never through a server.',
  'portada usar': 'Use the web version',
  'portada aplicación': 'iPhone app',
  'portada nota': 'Free, with nothing to install and no accounts.',
  'portada imagen': 'Illustration: a viewer watching live and, behind it, the camera streaming.',

  'pasos título': 'Three steps and you’re set',
  'pasos texto': 'With two devices on the same Wi-Fi. Nothing to install and nothing to sign up for.',
  'paso 1 título': 'Leave one device with the baby',
  'paso 1 texto':
    'Open the web version, tap “Camera” and allow the camera and the microphone. Leave it plugged in: the screen dims by itself and streaming continues.',
  'paso 2 título': 'Scan the QR code with the other',
  'paso 2 texto':
    'The camera shows a QR code. Scan it with the device you will watch from, or send it the link. Only needed the first time.',
  'paso 3 título': 'Watch and listen live',
  'paso 3 texto': 'After that, just open the page and tap “Viewer”.',
  'flujo imagen':
    'Animation: the camera starts streaming and shows a QR code; the other device scans it; the two find each other over the internet with encrypted messages; after that, video and sound go directly from one to the other over the Wi-Fi.',
  'flujo internet': 'Only to find each other',

  'funciones título': 'Made for the night',
  'funciones texto': 'Just enough for peace of mind in the next room, and nothing more.',
  'función alarma título': 'It tells you when the signal is lost',
  'función alarma texto':
    'If the camera stops responding, stops streaming or the sound stops, the viewer turns red and an alarm sounds.',
  'función sonido título': 'Noise at a glance',
  'función sonido texto':
    'Bars show the sound of the last 12 seconds, and an amber glow around the video lights up with noise.',
  'función noche título': 'Night mode',
  'función noche texto':
    'Asks the camera for more light in each frame and brightens the image. It is experimental and it is not night vision: in total darkness nothing can be seen.',
  'función red título': 'You know where it goes',
  'función red texto':
    'A pill over the video says “Local network only” when the stream travels only over your Wi-Fi. A route that leaves it is closed.',
  'función espectadores título': 'More than one viewer',
  'función espectadores texto':
    'Add viewers with the same QR code. From a computer too: copy the link and open it in its browser.',
  'función cámara título': 'The camera looks after itself',
  'función cámara texto': 'It keeps the screen on and dimmed, and reopens the camera if streaming stops.',

  'privacidad título': 'What happens on your Wi-Fi stays on your Wi-Fi',
  'privacidad texto': 'It doesn’t rest on a promise: it is how it is built, and it can be checked.',
  'privacidad nada título': 'Nothing is recorded',
  'privacidad nada texto':
    'Video and sound are never recorded or stored. No accounts, no cookies, no analytics and no ads.',
  'privacidad directo título': 'Directly between your devices',
  'privacidad directo texto':
    'Video and sound travel encrypted, from one device to the other over your Wi-Fi. Any route that leaves the local network is rejected.',
  'privacidad internet título': 'The internet, only to find each other',
  'privacidad internet texto':
    'In the web version, for the devices to find each other, a few encrypted pairing messages pass through public third-party servers. Those servers, and the host of this page, see your IP address, like any website. They receive no video or sound.',
  'privacidad código título': 'The code is public',
  'privacidad código texto': 'Anyone can read it and check what it does.',
  'privacidad código enlace': 'See the code on GitHub',

  'versiones título': 'Web today, apps on the way',
  'versiones texto':
    'The web version is the one you can use today. The iPhone app is in development, to go where a browser can’t; the Android app will come later.',
  'web nombre': 'Web version',
  'web etiqueta': 'Lite · Available',
  'web texto': 'Runs in the browser, with nothing to install.',
  'web punto 1': 'Camera and viewer in Safari, on iOS 16.4 or later; the viewer, in a computer’s browser too.',
  'web punto 2': 'The internet only to connect; after that, video and sound stay on your Wi-Fi.',
  'web punto 3': 'On the camera, the page open and in the foreground.',
  'web punto 4': 'Free, with no ads and no purchases.',
  'web abrir': 'Open the web version',
  'aplicación nombre': 'iPhone app',
  'aplicación etiqueta': 'In development',
  'aplicación etiqueta disponible': 'Available',
  'aplicación texto': 'A native app, for what a browser doesn’t allow. This is what we are aiming for:',
  'aplicación punto 1': 'A better image in the dark: direct control of the camera’s exposure and sensitivity.',
  'aplicación punto 2': 'Pairing without the internet: devices find each other on your Wi-Fi, with no third-party servers.',
  'aplicación punto 3': 'Sound keeps playing with the viewer locked or the app in the background.',
  'aplicación punto 4': 'A notification on the lock screen if the alarm goes off.',
  'aplicación nota': 'It isn’t available yet, and these features may change.',
  'aplicación aparte': 'The app and the web version don’t pair with each other.',
  'aplicación seguir': 'Follow development on GitHub',
  'aplicación descargar': 'Download on the App Store',
  'android nombre': 'Android app',
  'android etiqueta': 'Future development',
  'android texto': 'It will come after the iPhone app, and the two will work with each other.',
  'android punto 1': 'First the viewer; later, the camera too.',
  'android punto 2': 'A viewer on Android will see a camera on iPhone, and the other way round.',
  'android punto 3': 'As on iPhone: no internet needed to pair and no third-party servers.',
  'android nota': 'Its development hasn’t started yet and it has no date.',

  'requisitos título': 'What you need',
  'requisito 1': 'Every device on the same Wi-Fi. Guest networks, and networks that isolate devices from each other, don’t work.',
  'requisito 2': 'The camera device, plugged in.',
  'requisito 3': 'On iPhone, Safari with iOS 16.4 or later.',
  'requisito 4': 'The internet at the moment of connecting.',

  'preguntas título': 'Frequently asked questions',
  'pregunta fuera': 'Can I watch the baby from outside the home?',
  'respuesta fuera':
    'No. Video and sound only travel over your Wi-Fi: that is what keeps them private. From another network, the viewer can’t find the camera.',
  'pregunta graba': 'Is anything recorded or stored?',
  'respuesta graba':
    'No. There are no recordings, no accounts and no history. Each device keeps only the pairing code and the brightness setting, and “Unpair this device” deletes the code.',
  'pregunta internet': 'Does it need the internet?',
  'respuesta internet':
    'The web version does, only for the devices to find each other when connecting. Once connected, video and sound continue even if the internet goes down; reconnecting needs it again.',
  'pregunta corte': 'What happens if it cuts out?',
  'respuesta corte':
    'The viewer raises the alarm: a red screen, the reason and a chime that repeats. It goes off after 8 seconds without news from the camera, if the camera stops streaming or disconnects, or if the sound on your device has been stopped for 5 seconds. Keep the viewer’s page open: with the device locked, the system may pause it.',
  'pregunta precio': 'How much does it cost?',
  'respuesta precio': 'The web version is free, with no ads and no purchases.',
  'pregunta fecha': 'When is the iPhone app coming out?',
  'respuesta fecha': 'There is no date. It is in development; when it is available, the link will be on this page.',
  'respuesta fecha disponible': 'It is already available on the App Store.',
  'pregunta android': 'Will there be an Android app?',
  'respuesta android':
    'It is planned as future development, after the iPhone app, and still without a date. The viewer will come first and the camera later.',
  'pregunta supervisión': 'Does it replace watching the baby?',
  'respuesta supervisión':
    'No. It is an aid, not a medical device or a certified safety device: it doesn’t replace adult supervision.',

  'cierre título': 'Try it with two devices',
  'cierre texto': 'Open the web version on the one that stays with the baby and tap “Camera”.',

  'pie código': 'Code on GitHub',
  'pie licencia': 'License',
  'pie derechos': '© 2026 Dobra Tech Labs SL',
}
