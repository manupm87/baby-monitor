# Protocolo de la app nativa (versión 1)

El contrato entre cámara y espectador, sea iOS o Android. La implementación de
referencia está en `ios/BabyMonitorKit`; sus pruebas fijan los detalles. La web
no habla este protocolo.

## Clave de casa y QR

- 32 bytes aleatorios que crea la cámara la primera vez.
- El QR y el enlace para compartir: `babymonitor://casa#<clave>`, con la clave
  en base64url sin relleno (43 caracteres).
- Cada dispositivo la guarda en su almacén seguro (Keychain, Keystore), solo
  en ese dispositivo.

## Encontrarse: Bonjour / DNS-SD

- Tipo de servicio: `_babymonitor._tcp`, dominio `local.`.
- Nombre del servicio: `bm-` y los 8 primeros bytes de
  `HMAC-SHA256(clave, "servicio")` en hexadecimal en minúsculas (19
  caracteres en total).
- La cámara anuncia y escucha en un puerto TCP cualquiera. El espectador busca
  el servicio con su nombre exacto y conecta por TCP.
- Si Bonjour renombra el servicio de la cámara (`bm-… (2)`), ya hay otra
  cámara con la misma clave: la cámara lo dice en pantalla.
- Nunca por datos móviles.

## Canal de control

### Preámbulo (sin cifrar)

Al abrir la conexión, cada lado envía 20 bytes: `BMN1` en ASCII y 16 bytes
aleatorios nuevos (su "aleatorio"). Otro valor en los 4 primeros bytes, o un
aleatorio igual al propio, cierra la conexión.

### Claves de la sesión

```
sal       = aleatorio del espectador ‖ aleatorio de la cámara
c→e       = HKDF-SHA256(ikm = clave, sal, info = "bm1 camara-espectador", 32 bytes)
e→c       = HKDF-SHA256(ikm = clave, sal, info = "bm1 espectador-camara", 32 bytes)
```

Cada lado cifra con la clave de su sentido y descifra con la del otro.

### Mensajes

- En el cable: longitud en 4 bytes big-endian, y después
  `AES-256-GCM(mensaje)` como texto cifrado seguido de la etiqueta de 16
  bytes. Máximo 1 MiB.
- Nonce de 12 bytes: 4 bytes a cero y un contador de 8 bytes big-endian, que
  empieza en 0 en cada sentido y sube con cada mensaje. No va en el cable.
- Un mensaje que no descifra cierra la conexión (otra clave, repetido o fuera
  de orden).
- Si en 10 s no llega ningún mensaje que descifre, se cierra.

### Contenido

JSON UTF-8 con el tipo en `t`. Un tipo desconocido se ignora; un campo que
falta o tiene otro tipo hace que se ignore ese mensaje.

| `t` | Quién | Campos | Qué |
|---|---|---|---|
| `hola` | los dos, al conectar | `rol` (`camara`/`espectador`), `id` (texto, el mismo en cada conexión), `v` (entero, `1`) | Presentarse. Otra `v` → "Actualiza la app" y se cierra. |
| `oferta` | cámara | `sdp` | Oferta WebRTC, tras recibir el `hola` del espectador. |
| `respuesta` | espectador | `sdp` | Respuesta WebRTC. |
| `candidato` | los dos | `sdp` (línea `candidate:…`), `mid` (texto, opcional), `linea` (entero) | Candidato ICE. |
| `latido` | cámara, cada 2 s | `emitiendo` (bool: llega sonido), `imagen` (bool, opcional, `true` si falta: llega imagen), `espectadores` (entero), `noche` (bool, lo aplicado), `motivo` (texto, opcional), `nana` (texto, opcional: lo que suena) | Estado de la cámara. Sin imagen pero emitiendo (app en segundo plano, cámara ocupada): el espectador oye y lo dice, sin alarma. |
| `noche` | espectador | `on` (bool) | Pedir el modo noche; gana la última petición, también la de la propia cámara. La cámara contesta con un `latido`. Si a los 6 s `noche` no coincide, el espectador dice que la cámara no lo admite. |
| `nana` | espectador | `id` (texto, opcional: `brahms`, `estrellita`, `luna`, `ruido`; sin `id`, parar) | Que suene en la cámara, en bucle, hasta 30 min. Gana la última petición; la cámara también puede pararla. Un `id` desconocido se ignora. La cámara contesta con un `latido`. |
| `foto` | los dos | `jpg` (texto base64, solo de la cámara) | Sin `jpg`, el espectador pide una foto pequeña (el lado mayor ≤ 480 px); la cámara contesta con una si tiene imagen. Para la Live Activity del espectador, cada 10 s: con el móvil bloqueado el espectador no puede decodificar vídeo. |
| `adios` | los dos | — | Se va a propósito. |

## WebRTC

- Plan unificado, sin servidores ICE, sin candidatos TCP.
- La cámara envía vídeo (`sendonly`) y audio (`sendrecv`) en un flujo
  `camara`. El espectador recibe los dos y pone en el audio su voz
  (`sendrecv`), callada salvo mientras se le habla al bebé. Si la cámara
  ofrece el audio `sendonly`, el espectador no puede hablar.
- Vídeo: H.264 de preferencia, VP8 si no. Audio: Opus.
- El vídeo llega ya girado: el espectador quita de la oferta la extensión
  `urn:3gpp:video-orientation` (CVO), así que la cámara gira cada fotograma
  antes de enviarlo en vez de marcar el giro.
- Solo se envían y solo se aceptan candidatos `typ host` con dirección local:
  10/8, 172.16/12, 192.168/16, 169.254/16, `fe80::/10`, `fc00::/7`, o un
  nombre `.local`.

## Señal

- El espectador da la señal por perdida si pasan 8 s sin `latido`, si
  `emitiendo` es falso (no hay micrófono: una llamada u otra app), o si se
  cierra el canal. Sin latido o sin canal, además cierra lo que tenga y
  vuelve a buscar.
