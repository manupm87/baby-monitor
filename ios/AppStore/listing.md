# Publishing on the App Store

What to enter in App Store Connect and the steps to upload the app.

## Before uploading

- An Apple Developer Program account (paid). A free account can't upload to the store.
- In Xcode, the signing team (`DEVELOPMENT_TEAM`) must be that account's in all four project
  settings (app and widget, Debug and Release).
- Identifiers: `com.dobratechlabs.babymonitor` (app), `com.dobratechlabs.babymonitor.activity`
  (Live Activity) and `group.com.dobratechlabs.babymonitor` (App Group). They belong to the company
  even if the account is personal, so they don't change when the app moves to the Dobra Tech Labs
  account. Xcode registers them itself with automatic signing. The app's identifier can't be changed
  after the first upload.
- `MARKETING_VERSION` is 1.0 for the first public release. Bump `CURRENT_PROJECT_VERSION` on every
  upload (App Store Connect rejects a build number it has already seen).

## Uploading

1. Xcode › Product › Archive (with "Any iOS Device" selected at the top).
2. Organizer › Distribute App › App Store Connect.
3. In App Store Connect, the build shows up in TestFlight. Test it on two real iPhones.
4. Fill in the listing (below), pick that build and "Submit for Review".

## Listing

The store page is localized: English is the primary language, with a Spanish (Spain) localization.
Add both in App Store Connect (the app's version page › language menu at the top right).

### English (primary)

**Name** (30 characters): Nana Baby Monitor

**Subtitle** (30): Never leaves your home Wi-Fi

**Category**: Utilities (secondary: Lifestyle)

**Keywords** (100): babyphone,baby cam,nanny cam,sleep,crib,nursery,lullaby,white noise,private,no cloud,local,encrypted

Don't repeat words that are already in the name or the subtitle: Apple indexes those already.

**Description**:

> Nana turns the iPhones you already own into a baby monitor: one stays with your baby as the
> camera, the other lets you watch and listen from the next room.
>
> Video and sound go directly from one phone to the other over your home Wi-Fi, encrypted. There's
> no cloud, no accounts, no ads and no subscriptions: nothing leaves your network.
>
> • Pair with a QR code: open the app on the other phone and point it at the code.
> • Keep listening with the screen locked, with a Live Activity on the Lock Screen and in the
>   Dynamic Island.
> • Sound alerts: get a notification when there's sound in the baby's room, with the sensitivity
>   you choose, even with your phone locked.
> • "No signal" warning with an alarm if the connection is lost.
> • Warns you when the camera phone is low on battery or getting too hot.
> • A night log of what happened: sounds, signal losses and warnings.
> • Night mode for dimly lit rooms.
> • Talk to your baby, or play a lullaby or white noise, from the viewer.
> • Take photos and videos, saved to your Photos app.
> • Floating window to keep watching while you use other apps.
>
> You don't have to take our word for it: the code is public on GitHub, so anyone can check what
> it does.
>
> It's an aid for hearing and seeing your baby from another room. It isn't a medical device or a
> certified safety device, and it doesn't replace watching over your baby.

### Spanish (Spain)

**Nombre** (30 caracteres): Nana: vigilabebés

La marca es «Nana» en los dos idiomas; en español solo se traduce el descriptor (la gente busca
«vigilabebés», no «baby monitor»).

**Subtítulo** (30): No sale de la wifi de casa

**Palabras clave** (100): bebé,cámara,monitor,escucha bebés,dormir,cuna,canción de cuna,ruido blanco,privado,sin nube,cifrado

**Descripción**:

> Nana convierte los iPhone que ya tienes en un vigilabebés: uno se queda con el bebé como cámara
> y con el otro lo ves y lo oyes desde la habitación de al lado.
>
> El vídeo y el sonido van directamente de un móvil a otro por la wifi de casa, cifrados. No hay
> nube, cuentas, anuncios ni suscripciones: nada sale de tu red.
>
> • Vincula con un QR: abre la app en el otro móvil y apunta al código.
> • Sigue oyendo con la pantalla bloqueada, con una Live Activity en la pantalla de bloqueo y la
>   Dynamic Island.
> • Avisos de sonido: recibe una notificación cuando se oye algo en la habitación del bebé, con la
>   sensibilidad que elijas, aunque tengas el móvil bloqueado.
> • Aviso de "Sin señal" con alarma si se pierde la conexión.
> • Te avisa si al móvil que hace de cámara le queda poca batería o se calienta demasiado.
> • Un registro de la noche: sonidos, cortes de señal y avisos.
> • Modo noche para habitaciones con poca luz.
> • Habla al bebé, pon una nana o ruido blanco desde el espectador.
> • Haz fotos y vídeos, que se guardan en tu app Fotos.
> • Ventana flotante para seguir viendo mientras usas otras apps.
>
> No hace falta que te fíes de nuestra palabra: el código es público en GitHub y cualquiera puede
> comprobar lo que hace.
>
> Es una ayuda para oír y ver al bebé desde otra habitación. No es un producto sanitario ni un
> dispositivo de seguridad certificado, y no sustituye a vigilar al bebé.

### Both languages

**Privacy Policy URL** (the pages live in `public/ios/` and are published with the website):

- English: https://nanababy.cam/ios/privacy.html
- Spanish: https://nanababy.cam/ios/privacy.es.html

**Support URL**: https://nanababy.cam/en/ (English) and
https://nanababy.cam/ (Spanish). Their footer has the contact email
(`CONTACT_EMAIL` in `src/landing/site.ts`).

**Copyright**: 2026 Dobra Tech Labs SL. With a personal account, Apple shows your name as the
seller. Enter whichever applies.

**Age rating**: answer "No" to everything. It comes out as 4+.

## App privacy (the labels)

"Do you or your third-party partners collect data from this app?": **No**. Neither the app nor any
server receives data: there are no servers. Photos and videos are only saved on the user's phone,
and Apple doesn't count that as collection.

## Encryption (export compliance)

`ITSAppUsesNonExemptEncryption = NO` is already in `Config/Info.plist`, so App Store Connect doesn't
ask. The app only uses standard encryption (WebRTC's DTLS-SRTP and CryptoKit's AES-GCM) to protect
the user's own communication. This falls under the mass-market encryption exemption. If in doubt,
Apple's questionnaire is in App Store Connect › the app › App Information.

## EU trader status (Digital Services Act)

App Store Connect › Business asks whether you're a trader before the app can be offered in the EU.
A trader's address, phone and email are shown on the listing. A free app with no commercial purpose
can be declared as non-trader; if the app will earn money (now or through the company later), it's
a trader. Decide this before the first release in the EU.

## App Review Information

Set "Sign-in required" to **No**.

Notes for the reviewer:

> The app needs two iPhones on the same Wi-Fi network. It has no account and no server: video and
> audio go directly between the two devices over the local network.
>
> 1. On iPhone A, open Nana and tap Start. It becomes the camera and shows a QR code. Allow
>    camera, microphone and local network access.
> 2. On iPhone B, open Nana, tap Start and point it at the QR code on iPhone A (a camera with no
>    viewers reads QR codes). iPhone B becomes the viewer and shows the live video from iPhone A.
> 3. Lock iPhone B: the sound keeps playing and a Live Activity shows the status.
> 4. Turn off Wi-Fi on iPhone A: iPhone B shows "No signal" and sounds an alarm.

Version 1.0 went to review without a demo video. If the reviewer asks for one, film both phones,
attach it under "Attachment" and add "A demo video filming both phones is attached." to the notes.

## Screenshots

App Store Connect requires the 6.3" iPhone size (1206 × 2622 portrait or 2622 × 1206 landscape) and
scales it down for smaller iPhones. The iPhone 17 Pro simulator has exactly that size, a clean status
bar (`xcrun simctl status_bar <device> override --time 9:41 …`) and no personal data. It has no
camera, but it can be the viewer of a real iPhone's camera: open that camera's pairing link in it
with `xcrun simctl openurl <device> '<link>'`. The camera's own screen (with its QR code) has to be
captured on a real iPhone.

The store screenshots have a caption over the brand background, with the capture below. They're
rendered by `screenshots/render.py` from the captions in `screenshots/shots.json` and the captures
in `screenshots/input/<lang>/<id>.png`; the results land in `screenshots/output/<lang>/`, with the
product page header (`header.png`, 3840 × 1646). Neither folder is committed: the captures show the
family's home. Don't let a baby's face be recognizable: blur it (the Live Activity's thumbnail too).

Order: the camera with its QR code, the viewer live (night mode), the Live Activity on the Lock
Screen, the lullaby picker, the sound alert and the welcome. One set per localization.
