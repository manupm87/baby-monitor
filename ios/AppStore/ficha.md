# Publicar en el App Store

Lo que hay que poner en App Store Connect y los pasos para subir la app.

## Antes de subir

- Cuenta del Apple Developer Program (de pago). La cuenta gratuita no sube a la tienda.
- En Xcode, el equipo de firma (`DEVELOPMENT_TEAM`) debe ser el de esa cuenta en los cuatro
  ajustes del proyecto (app y widget, Debug y Release).
- Identificadores: `com.dobratechlabs.babymonitor` (app), `com.dobratechlabs.babymonitor.actividad`
  (Live Activity) y `group.com.dobratechlabs.babymonitor` (App Group). Son de la empresa aunque la
  cuenta sea personal: así no cambian al pasar la app a la cuenta de Dobra Tech Labs. Xcode los
  registra solo con la firma automática. El de la app no se puede cambiar después de la primera subida.
- Subir `MARKETING_VERSION` (hoy 0.1) a 1.0 para la primera versión pública y
  `CURRENT_PROJECT_VERSION` en cada subida.

## Subir

1. Xcode › Product › Archive (con "Any iOS Device" arriba).
2. Organizer › Distribute App › App Store Connect.
3. En App Store Connect, la versión aparece en TestFlight. Probarla en dos iPhones de verdad.
4. Rellenar la ficha (abajo), elegir esa versión y "Enviar a revisión".

## Ficha

**Nombre** (30 caracteres): Monitor de bebé: wifi de casa

**Subtítulo** (30): Sin nube, de móvil a móvil

**Categoría**: Utilidades (secundaria: Estilo de vida)

**Palabras clave** (100): bebé,vigilabebés,cámara,monitor,dormir,cuna,wifi,nana,ruido blanco,privado,sin nube

**Descripción**:

> Usa un iPhone como cámara de bebé y otro para verlo y oírlo.
>
> El vídeo y el sonido van directamente de un móvil a otro por la wifi de casa, cifrados. No hay
> nube, cuentas, anuncios ni suscripciones: nada sale de tu red.
>
> • Vincula con un QR: abre la app en el otro móvil y apunta al código.
> • Sigue oyendo con la pantalla bloqueada, con una Live Activity en la pantalla de bloqueo y la
>   Dynamic Island.
> • Aviso de "Sin señal" con alarma si se pierde la conexión.
> • Modo noche para habitaciones con poca luz.
> • Habla al bebé, pon una nana o ruido blanco desde el espectador.
> • Haz fotos y vídeos, que se guardan en tu app Fotos.
> • Ventana flotante para seguir viendo mientras usas otras apps.
>
> Es una ayuda para oír y ver al bebé desde otra habitación. No es un producto sanitario ni un
> dispositivo de seguridad certificado, y no sustituye a vigilar al bebé.

**URL de privacidad**: publicar `privacidad.html` (en esta carpeta) en la web y poner su URL.

**URL de soporte**: la web del proyecto o una página con un email de contacto.

**Copyright**: 2026 Dobra Tech Labs SL. Con una cuenta personal, Apple enseña tu nombre como
vendedor. Pon aquí el que corresponda.

**Clasificación por edades**: responder "No" a todo. Sale 4+.

## Privacidad de la app (las etiquetas)

"¿Recoges datos de esta app?": **No**. Ni la app ni ningún servidor reciben datos: no hay servidores.
Las fotos y vídeos se guardan solo en el móvil del usuario, y Apple no lo cuenta como recogida.

## Cifrado (exportación)

`ITSAppUsesNonExemptEncryption = NO` ya está en `Config/Info.plist`, así que App Store Connect no
pregunta. La app solo usa cifrado estándar (DTLS-SRTP de WebRTC y AES-GCM de CryptoKit) para
proteger la comunicación del propio usuario. Esto entra en la exención de cifrado de mercado
masivo. Si tienes dudas, el cuestionario de Apple está en App Store Connect › la app › Información
de la app.

## Información para la revisión

Marcar "Se requiere inicio de sesión": **No**.

Notas para el revisor:

> The app needs two iPhones on the same Wi-Fi network. It has no account and no server: video and
> audio go directly between the two devices over the local network.
>
> 1. On iPhone A, open the app. It starts as the camera and shows a QR code. Allow camera,
>    microphone and local network access.
> 2. On iPhone B, open the app and point it at the QR code on iPhone A (a camera with no viewers
>    reads QR codes). iPhone B becomes the viewer and shows the live video from iPhone A.
> 3. Lock iPhone B: the sound keeps playing and a Live Activity shows the status.
> 4. Turn off Wi-Fi on iPhone A: iPhone B shows "Sin señal" and sounds an alarm.
>
> A demo video is attached.

Adjuntar un vídeo corto grabando los dos móviles. Ayuda mucho, porque el revisor a veces solo
tiene un dispositivo.

## Capturas

Hacen falta capturas de iPhone de 6,9" (1320 × 2868 o 1290 × 2796). Con 3–5 basta:
cámara con el QR, espectador en directo, modo noche, la Live Activity en la pantalla de bloqueo y
el selector de nanas. Como la app no funciona en el simulador sin cámara, hay que hacerlas en un
iPhone de verdad.
