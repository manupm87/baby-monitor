# App nativa (iOS, luego Android): diseño

Fecha: 2026-12-05. Aprobado por Manu en conversación.

## Para qué

Lo mismo que la web, pero sin sus límites: que el espectador suene y pite con
el móvil bloqueado, que la cámara no dependa de lo que Safari permita, y que
para conectar no haga falta internet.

## Objetivos

- Una app de iOS que hace de cámara o de espectador, como la web.
- Más adelante, una app de Android que habla con la de iOS en los dos
  sentidos: cámara Android con espectador iPhone, y al revés.
- Vídeo, audio y el saludo para conectarse van solo por la wifi de casa. Sin
  relés, sin servidores, sin internet.
- Con el espectador bloqueado, el audio sigue y la alarma suena.

## Fuera de la primera versión

Lo mismo que en la web: grabar, aviso de llanto, hablarle al bebé, visión
nocturna. También queda fuera hablar con la web: la app y la web son mundos
separados (decisión de Manu).

## Lo que haría que fuera un fracaso

- Que el stream salga de la red local.
- Que la cámara se corte en silencio y los padres no se enteren.
- Que la app deje de abrirse una noche porque ha caducado (ver "Cuenta
  gratuita").

## Restricciones

- Se instala con la cuenta gratuita de Apple desde Xcode: la app caduca a los
  7 días y hay que reinstalarla en cada iPhone. Sin notificaciones push, sin
  enlaces universales, sin capacidades que pidan aprobación de Apple (alertas
  críticas, cámara en segundo plano).
- iOS no deja usar la cámara en segundo plano a una app normal: el iPhone
  cámara sigue con la app en primer plano, la pantalla encendida y enchufado.
  Con una app eso sí es fiable (`isIdleTimerDisabled`), a diferencia de Wake
  Lock en Safari.
- Android tiene que poder hablar con iOS: ni el protocolo ni el códec pueden
  ser solo de Apple.
- Redes de invitados o con aislamiento de clientes siguen sin funcionar.
  Bonjour (mDNS) además necesita que la wifi deje pasar multicast, como casi
  todas las de casa.

## Enfoques considerados

1. **WebRTC nativo + Bonjour para encontrarse (elegido).** La librería WebRTC
   de Google existe compilada para iOS y para Android, con el mismo RTP, los
   mismos códecs, búfer de reproducción, cancelación de eco y ajuste de
   calidad. Los dispositivos se encuentran con Bonjour/mDNS (en Android,
   `NsdManager`), y el saludo de WebRTC (SDP y candidatos) va por un socket
   TCP en la propia wifi, cifrado con la clave del QR.
2. **Solo Apple: Network.framework + VideoToolbox.** Sin dependencias, pero
   Android tendría que reimplementar el mismo formato a mano, y hay que
   escribir el búfer de reproducción, la sincronía de audio y vídeo y la
   recuperación de pérdidas.
3. **WebRTC + relés Nostr, como la web.** Necesita internet para conectar y
   no aporta nada si no hay que hablar con la web.

Manu apuntó la 1 por Android; es también la que recomiendo.

## Diseño

### Emparejamiento

- La cámara crea la primera vez una clave aleatoria de 32 bytes y la guarda
  en el llavero (Keychain; en Android, Keystore).
- El QR lleva `babymonitor://casa#<clave en base64url>`. Lo lee el escáner de
  la propia app, o la cámara del sistema, que abre la app por el esquema.
  "Compartir enlace" envía el mismo texto.
- Cada espectador guarda la clave en su llavero. "Desvincular este
  dispositivo" la borra solo de ese dispositivo, como en la web.

### Encontrarse por la wifi

- La cámara anuncia un servicio Bonjour `_babymonitor._tcp`. El nombre del
  servicio es el principio de `HMAC(clave, "servicio")` en hexadecimal: un
  espectador reconoce su cámara sin que la red vea la clave, y dos casas en
  la misma wifi no se mezclan.
- El espectador busca ese nombre y abre un TCP al puerto anunciado. Si no lo
  encuentra en 30 s, lo dice y explica qué revisar (misma wifi, red de
  invitados, permiso de red local), sin alarma.
- iOS pide el permiso de "red local" la primera vez
  (`NSLocalNetworkUsageDescription`, `NSBonjourServices`).

### Canal de control (el saludo)

- Mensajes JSON con su longitud delante, cifrados con AES-256-GCM.
- Al abrir la conexión cada lado envía 16 bytes aleatorios; la clave de la
  sesión sale de `HKDF(clave, los dos aleatorios)`, una por sentido, y el
  nonce es un contador. Un mensaje que no descifra cierra la conexión. Así
  nadie en la wifi sin la clave puede ni hablar con la cámara ni hacerse
  pasar por ella, y las huellas DTLS del SDP van protegidas.
- Mensajes: `hola` (rol, id del dispositivo, versión del protocolo),
  `oferta`/`respuesta` (SDP), `candidato`, `latido` (cada 2 s, con el estado
  de la cámara: emitiendo, número de espectadores, modo noche aplicado),
  `noche` (pedir encender o apagar), `adios`.
- El canal se queda abierto mientras dura la conexión: sirve de latido y de
  segunda señal de vida aparte de WebRTC.
- El formato va en `docs/protocolo.md`, que es el contrato con Android. Una
  versión del protocolo que no entiende la otra parte se dice en pantalla
  ("Actualiza la app en este dispositivo").

### Solo red local

- WebRTC sin servidores ICE (sin STUN ni TURN).
- Cada lado solo envía y solo acepta candidatos con direcciones privadas
  (10/8, 172.16/12, 192.168/16, 169.254/16, IPv6 `fe80::/10` y `fc00::/7`).
- Al conectar se mira el par de candidatos elegido; si alguno no es local, se
  cierra la conexión y se dice "¡NO es solo red local!".
- La WebRTC nativa no esconde las direcciones tras nombres `.local`, así que
  la píldora de red siempre puede decir "Solo red local" de verdad (en la web
  a veces decía "sin comprobar").

### Modo Cámara

- Cámara trasera y micro; "Girar" cambia de cámara sin renegociar.
- H.264 por hardware de preferencia; VP8 como reserva si el otro no lo
  acepta.
- La pantalla no se apaga (`isIdleTimerDisabled`). A los 10 s sin tocarla se
  pone negra con el estado tenue y baja el brillo de la pantalla; un toque la
  devuelve.
- Vigila la captura: si se interrumpe (llamada, otra app con la cámara,
  Centro de Control) la vuelve a abrir sola al poder y avisa a los
  espectadores en el latido.
- Segundo plano (pedido por Manu el 2026-12-05): con la app de la cámara en
  segundo plano o el móvil bloqueado iOS corta la cámara, pero no el
  micrófono. La cámara sigue emitiendo solo sonido (`imagen: false` en el
  latido) y el espectador lo dice sin alarma. Para que siga escuchando en la
  wifi sin espectadores conectados, reproduce silencio en bucle (modo de
  audio en segundo plano). Si una llamada se queda el micrófono, el latido
  dice `emitiendo: false` y el espectador da la alarma.
- Si el iPhone se calienta (`thermalState` grave), baja resolución y
  fotogramas antes de que iOS corte la cámara, y lo dice.
- Modo noche: menos fotogramas por segundo, exposición más larga y el realce
  de poca luz de la cámara cuando lo tiene. El latido dice lo aplicado de
  verdad.
- Varios espectadores a la vez, una conexión WebRTC por espectador.

### Modo Espectador

- Vídeo, barras de sonido de 12 s, halo ámbar con el ruido, brillo de 100 a
  300 %, modo noche, pantalla completa: como en la web.
- Sin "Toca para ver": una app puede sonar sin un toque.
- Segundo plano: modo de audio en segundo plano (`UIBackgroundModes: audio`)
  con la sesión de audio en reproducción. Con el móvil bloqueado sigue el
  audio, sigue el latido y la alarma suena.
- Alarma si pasan 8 s sin latido, si la cámara dice que ha dejado de emitir,
  si se cae la conexión o si el audio de este dispositivo se para 5 s
  (interrupción de audio por una llamada). Mismo timbre de dos notas cada
  4 s, "Silenciar alarma" y la franja roja.
- Además de la alarma, una notificación local con sonido, por si el
  espectador está en silencio o la app la ha cerrado iOS.
- Reconexión sola: vuelve a buscar por Bonjour y a conectar sin tocar nada.

### Cuenta gratuita

- La app lee la fecha de caducidad de su perfil de instalación
  (`embedded.mobileprovision`) y la muestra en el inicio. Dos días antes
  avisa en todas las pantallas: "Esta app caduca el <día>. Vuelve a
  instalarla desde el Mac."

### Proyecto

- Carpeta `ios/` en este repositorio: proyecto Xcode, SwiftUI, iOS 17 o
  posterior, español e inglés (String Catalog, mismos textos que la web).
- WebRTC con Swift Package Manager (binario precompilado de la librería de
  Google, licencia BSD). Ninguna otra dependencia.
- La lógica que no toca el hardware (protocolo, cifrado, alarma, latido,
  filtros de red, medidor) va en un paquete Swift aparte con pruebas que
  corren sin iPhone.
- `android/` más adelante, con `docs/protocolo.md` como contrato.

## Decisiones de Claude (no de Manu)

- Bonjour en vez de relés: con la app ya no hace falta internet para nada.
- Cifrado del canal de control a mano con AES-GCM y no TLS con clave
  compartida: Android no tiene TLS-PSK fiable y así el mismo código vale en
  los dos.
- Canal de control propio por TCP en vez del canal de datos de WebRTC: hace
  falta antes de que exista WebRTC y sirve de segunda señal de vida.
- iOS primero; Android después, sobre el mismo protocolo.
- Orden de construcción: primero una prueba mínima entre dos iPhones
  (Bonjour + canal cifrado + WebRTC con audio y vídeo), porque de ella
  depende todo; después el segundo plano del espectador, que es la razón de
  la app.

## Riesgos, de más a menos probable

1. La app caduca a los 7 días y una noche no abre. Mitigación: aviso en la
   app; aun así depende de que alguien reinstale.
2. H.264 entre la WebRTC de iOS y la de Android no se entiende en algunos
   móviles (perfiles distintos). Mitigación: VP8 como reserva.
3. iOS suspende el espectador bloqueado pese al modo de audio (por ejemplo,
   si la sesión de audio queda inactiva tras una llamada). Mitigación:
   reactivar la sesión al acabar la interrupción, notificación local; se
   comprueba en iPhone de verdad.
4. La wifi de casa no deja pasar mDNS entre dispositivos. Mitigación: el
   mensaje de los 30 s; sin alternativa sin internet.
5. Calor y batería del móvil cámara toda la noche (mismo riesgo que la web,
   con más control: `thermalState`).
6. Imagen pobre a oscuras: sigue haciendo falta una luz tenue.

## Aviso

Es una ayuda casera, no un dispositivo de seguridad certificado.
