// Landing page text in English. This dictionary is the base: its keys define `LandingKey`, and the Spanish
// one (./es.ts) must have exactly the same keys (the compiler enforces it). The labels that also appear in
// the web app ("Camera", "Live", "Local network only"…) aren't repeated here: they come from src/texts.
//
// Style: follows the glossary in src/texts/en.ts: "camera", "viewer", "device" (never "phone"; "iPhone" is
// the product name), "streams", "live", "pair", "Wi-Fi", "app"; sentence case, no exclamation marks,
// quotes “…”.
//
// Recording: nothing is recorded unless the person takes a photo or video themselves, and that stays only
// on their own device. Never "never recorded" on its own. The web version needs the internet for the
// devices to find each other: never say it works without it.
//
// Every sentence about the web version is a public promise, checked against the README and the code; if
// they change, change this too. About the iPhone app, only what its design has settled is said
// (docs/superpowers/specs/2026-12-05-native-app-design.md), as an intention
// and not as a fact: it isn't published yet.
export const en = {
  'meta title': 'Nana Baby Monitor: live video and sound that stay on your Wi-Fi',
  'meta description':
    'Nana turns the devices you already own into a baby monitor. Live, encrypted video and sound that stay on your Wi-Fi. Nothing is recorded unless you take a photo or video yourself. No accounts and nothing to install.',

  'nav name': 'Sections',
  'nav how': 'How it works',
  'nav privacy': 'Privacy',
  'nav versions': 'iPhone app',
  'nav open': 'Open the web version',
  'skip link': 'Skip to content',
  'pause animations': 'Pause animations',
  'other language': 'Español',
  'other language notice': 'Esta página está disponible en español.',
  'other language go': 'Leer en español',

  'hero eyebrow': 'Private · Local · No accounts',
  'hero title': 'The baby monitor that never leaves your Wi-Fi',
  'hero text':
    'Leave one device with the baby and watch and listen live from another. Video and sound travel encrypted, directly between your devices, never through a server. Nothing is recorded unless you take a photo or video yourself.',
  'hero use': 'Use the web version',
  'hero app': 'iPhone app',
  'hero note': 'Free, with nothing to install and no accounts.',
  'hero image': 'Illustration: a viewer watching live and, behind it, the camera streaming.',
  // The share image (public/og-*.png, drawn by scripts/landing/og.mjs), for those who can't see it.
  'og image alt': 'The words “The baby monitor that never leaves your Wi-Fi” next to two screens: a viewer watching live and the camera streaming.',

  'steps title': 'Three steps and you’re set',
  'steps text': 'With two devices on the same Wi-Fi. Nothing to install and nothing to sign up for.',
  'step 1 title': 'Leave one device with the baby',
  'step 1 text':
    'Open the web version, tap “Camera” and allow the camera and the microphone. Leave it plugged in: the screen dims by itself and streaming continues.',
  'step 2 title': 'Scan the QR code with the other',
  'step 2 text':
    'The camera shows a QR code. Scan it with the device you will watch from, or send it the link. Only needed the first time.',
  'step 3 title': 'Watch and listen live',
  'step 3 text': 'After that, just open the page and tap “Viewer”.',
  // The pairing animation: its description (for those who can't see it) and the label of the internet step.
  'flow image':
    'Animation: the camera starts streaming and shows a QR code; the other device scans it; the two find each other over the internet with encrypted messages; after that, video and sound go directly from one to the other over the Wi-Fi.',
  'flow internet': 'Only to find each other',

  'features title': 'Made for the night',
  'features text': 'Just enough for peace of mind in the next room, and nothing more.',
  'feature alarm title': 'It tells you when the signal is lost',
  'feature alarm text':
    'If the camera stops responding, stops streaming or the sound stops, the viewer turns red and an alarm sounds.',
  'feature sound title': 'Noise at a glance',
  'feature sound text':
    'Bars show the sound of the last 12 seconds, and an amber glow around the video lights up with noise.',
  'feature night title': 'Night mode',
  'feature night text':
    'Asks the camera for more light in each frame and brightens the image. It is experimental and it is not night vision: in total darkness nothing can be seen.',
  'feature network title': 'You know where it goes',
  'feature network text':
    'A pill over the video says “Local network only” when the stream travels only over your Wi-Fi. A route that leaves it is closed.',
  'feature viewers title': 'More than one viewer',
  'feature viewers text':
    'Add viewers with the same QR code. From a computer too: copy the link and open it in its browser.',
  'feature camera title': 'The camera looks after itself',
  'feature camera text': 'It keeps the screen on and dimmed, and reopens the camera if streaming stops.',
  // Under the alarm feature and in the web version card: the browser can't sound it with the viewer locked.
  'lock warning': 'Keep the viewer unlocked with the page open: with the screen locked, the alarm may not sound.',

  'privacy title': 'What happens on your Wi-Fi stays on your Wi-Fi',
  'privacy text': 'It doesn’t rest on a promise: it is how it is built, and it can be checked.',
  'privacy nothing title': 'Nothing is recorded unless you choose',
  'privacy nothing text':
    'Nothing is recorded unless you take a photo or video yourself, and then it is kept only on your device. No accounts, no cookies, no analytics and no ads.',
  'privacy direct title': 'Directly between your devices',
  'privacy direct text':
    'Video and sound travel encrypted, from one device to the other over your Wi-Fi. Any route that leaves the local network is rejected.',
  'privacy internet title': 'The internet, only to find each other',
  'privacy internet text':
    'In the web version, for the devices to find each other, a few encrypted pairing messages pass through public third-party servers. Those servers, and the host of this page, see your IP address, like any website. They receive no video or sound.',
  'privacy code title': 'The code is public',
  'privacy code text': 'Anyone can read it and check what it does.',
  'privacy code link': 'See the code on GitHub',

  'versions title': 'Web today, apps on the way',
  'versions text':
    'The web version is the one you can use today. The iPhone app is in development, to go where a browser can’t; the Android app will come later.',
  'web name': 'Web version',
  'web tag': 'Lite · Available',
  'web text': 'Runs in the browser, with nothing to install.',
  'web point 1': 'Camera and viewer in Safari, on iOS 16.4 or later; the viewer, in a computer’s browser too.',
  'web point 2': 'Needs the internet for the devices to find each other; video and sound stay on your Wi-Fi.',
  'web point 3': 'On the camera, the page open and in the foreground.',
  'web point 4': 'Free, with no ads and no purchases.',
  'web open': 'Open the web version',
  'app name': 'iPhone app',
  'app tag': 'In development',
  'app tag available': 'Available',
  'app text': 'A native app, for what a browser doesn’t allow. This is what we are aiming for:',
  'app point 1': 'A better image in the dark: direct control of the camera’s exposure and sensitivity.',
  'app point 2': 'Pairing without the internet: devices find each other on your Wi-Fi, with no third-party servers.',
  'app point 3': 'Sound keeps playing with the viewer locked or the app in the background.',
  'app point 4': 'Notifications on the lock screen when there’s sound in the room or the signal is lost, and a warning if the camera’s battery runs low.',
  // Only while it isn't published; the second sentence ('app separate'), always.
  'app note': 'It isn’t available yet, and these features may change.',
  'app separate': 'The app and the web version don’t pair with each other.',
  'app follow': 'Follow development on GitHub',
  'app download': 'Download on the App Store',
  // Android: settled in the same design (phases 2 and 3, after iPhone), not started and with no date.
  'android name': 'Android app',
  'android tag': 'Future development',
  'android text': 'It will come after the iPhone app, and the two will work with each other.',
  'android point 1': 'First the viewer; later, the camera too.',
  'android point 2': 'A viewer on Android will see a camera on iPhone, and the other way round.',
  'android point 3': 'As on iPhone: no internet needed to pair and no third-party servers.',
  'android note': 'Its development hasn’t started yet and it has no date.',

  'requirements title': 'What you need',
  'requirement 1': 'Every device on the same Wi-Fi. Guest networks, and networks that isolate devices from each other, don’t work.',
  'requirement 2': 'The camera device, plugged in.',
  'requirement 3': 'On iPhone, Safari with iOS 16.4 or later.',
  'requirement 4': 'An internet connection, for the devices to find each other.',

  'faq title': 'Frequently asked questions',
  'question away': 'Can I watch the baby from outside the home?',
  'answer away':
    'No. Video and sound only travel over your Wi-Fi: that is what keeps them private. From another network, the viewer can’t find the camera.',
  'question recording': 'Is anything recorded or stored?',
  'answer recording':
    'Only if you take a photo or video yourself, and then it is kept only on your device. There are no accounts and no history. Each device keeps only the pairing code and the brightness setting, and “Unpair this device” deletes the code.',
  'question internet': 'Does it need the internet?',
  'answer internet':
    'Yes, the web version does: the devices find each other through public servers on the internet. Video and sound don’t go through them: they travel only over your Wi-Fi.',
  'question dropout': 'What happens if it cuts out?',
  'answer dropout':
    'The viewer raises the alarm: a red screen, the reason and a chime that repeats. It goes off after 8 seconds without news from the camera, if the camera stops streaming or disconnects, or if the sound on your device has been stopped for 5 seconds. Keep the viewer’s page open: with the device locked, the system may pause it.',
  'question price': 'How much does it cost?',
  'answer price': 'The web version is free, with no ads and no purchases.',
  'question date': 'When is the iPhone app coming out?',
  'answer date': 'There is no date. It is in development; when it is available, the link will be on this page.',
  'answer date available': 'It is already available on the App Store.',
  'question android': 'Will there be an Android app?',
  'answer android':
    'It is planned as future development, after the iPhone app, and still without a date. The viewer will come first and the camera later.',
  'question supervision': 'Does it replace watching the baby?',
  'answer supervision':
    'No. It is an aid, not a medical device or a certified safety device: it doesn’t replace adult supervision.',

  'closing title': 'Try it with two devices',
  'closing text': 'Open the web version on the one that stays with the baby and tap “Camera”.',

  'footer code': 'Code on GitHub',
  'footer license': 'License',
  'footer privacy': 'iPhone app privacy',
  'footer contact': 'Contact',
  'footer rights': '© 2026 Dobra Tech Labs SL',
} as const satisfies Record<string, string>

export type LandingKey = keyof typeof en
