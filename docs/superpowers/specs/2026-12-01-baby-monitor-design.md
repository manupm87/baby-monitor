# Baby monitor: diseño

Fecha: 2026-12-01. Aprobado por Manu en conversación.

## Para qué

Vigilar el sueño del bebé con los móviles que ya hay en casa. Un iPhone se
deja en la cuna grabando con cámara y micro desde una página web; el resto de
dispositivos de casa abren la misma web para verlo y oírlo.

## Objetivos

- Abrir la web y ver al niño, sin instalar nada.
- El vídeo y el audio viajan solo por la wifi de casa, de dispositivo a
  dispositivo.
- Sin servidor propio: la web es estática.
- Aguantar toda la noche sin que nadie toque el móvil cámara.
- Que un corte de señal nunca se confunda con "el bebé duerme".

## Fuera de la primera versión

Grabar, detectar llanto con notificaciones, hablarle al bebé desde el otro
móvil, visión nocturna.

## Lo que haría que fuera un fracaso

- Que el stream salga de la red local.
- Que la cámara se corte en silencio y los padres no se enteren.

## Restricciones

- Todos los dispositivos son iPhone al principio (Safari). Debe funcionar
  también en navegadores de escritorio.
- El PC de desarrollo es Windows: sin Mac, no hay app nativa de iOS.
- Cámara y micro solo funcionan en páginas HTTPS.
- Una página web no puede abrir puertos ni descubrir dispositivos en la red
  local (comprobado en diciembre de 2026: Direct Sockets solo en ChromeOS,
  Local Peer-to-Peer es borrador).
- iOS corta la cámara si la página pasa a segundo plano o el móvil se
  bloquea: el iPhone cámara debe estar con la pantalla encendida, la web en
  primer plano y enchufado.
- En iPhone el audio con el móvil bloqueado solo es fiable en Safari, no como
  app instalada en la pantalla de inicio.
- Redes de invitados o wifi con aislamiento de clientes no funcionan, sin
  alternativa posible.

## Enfoques considerados

1. **Web estática + saludo cifrado por relés públicos (elegido).** Los
   dispositivos se encuentran a través de relés Nostr e intercambian unos
   pocos KB cifrados con un código de casa. Vídeo y audio van directos por la
   wifi. Hace falta internet en el momento de conectar, no después.
2. **Emparejamiento manual por QR.** Ningún tercero, pero cada espectador
   tendría que escanear un QR en cada sentido con los dos móviles delante.
   Poco práctico con el móvil ya colocado en la cuna.
3. **Mini programa en un PC de casa.** Funciona sin internet, pero deja de
   ser web estática y exige el PC encendido.
4. **App nativa en el móvil cámara.** Es lo que permitiría anunciarse en la
   red local, pero con iPhones exige Mac y cuenta de desarrollador, y no
   quita la limitación de la pantalla encendida.

Manu eligió la 1: quiere web estática y todos los móviles son iPhone.

## Diseño

Una sola página con dos modos, "Cámara" y "Ver".

**Código de casa.** El iPhone cámara lo genera la primera vez (aleatorio,
largo) y lo muestra como QR con un enlace a la web. El código viaja en el
fragmento de la URL (`#`), que no se envía al servidor. Los demás lo escanean
una vez y queda guardado en el dispositivo. Después basta con abrir la web.

**Modo Cámara.**
- Cámara trasera y micro.
- Impide el bloqueo automático (Wake Lock) y lo vuelve a pedir si la página
  recupera el primer plano.
- A los pocos segundos pasa a pantalla negra atenuada; un toque la despierta.
- Vigila la captura: si una pista termina o deja de dar imagen, la reinicia.
- Muestra cuántos dispositivos están viendo.

**Modo Ver.**
- Un toque para empezar (iOS lo exige para reproducir audio).
- Vídeo y sonido. El audio sale por un elemento de audio para que siga con el
  móvil bloqueado.
- Indicador de nivel de ruido.
- Control de brillo por software para habitación oscura.
- Aviso de desconexión: si se pierde la señal, suena una alarma y se muestra
  en pantalla.

**Red.**
- Emparejamiento con Trystero sobre relés Nostr; el código de casa es a la vez
  la sala y la contraseña que cifra el saludo.
- `iceServers: []`: sin STUN ni TURN, así que solo existen rutas dentro de la
  red local.
  Corrección (revisión final): eso solo quita STUN y TURN; los candidatos
  `host` pueden llevar direcciones públicas (IPv6 global), así que la web
  además filtra los candidatos a direcciones privadas en los dos sentidos y
  cierra una conexión cuya ruta visible no es local.
- El modo Cámara envía; los modos Ver solo reciben.

## Decisiones de Claude (no de Manu)

- Vite + TypeScript sin framework; Trystero empaquetado en el bundle para no
  depender de CDNs.
- Publicación en GitHub Pages en la cuenta de Manu, con confirmación suya
  antes de publicar.
- La interfaz en español.
- Orden de construcción: primero una prueba mínima de conexión entre dos
  iPhones, porque hay un punto sin confirmar del que depende todo lo demás.

## Riesgos, de más a menos probable

1. El iPhone cámara se bloquea, pasa a segundo plano o alguien baja el Centro
   de Control, y la captura muere. Mitigación: Wake Lock, vigilancia de la
   captura y aviso de desconexión en los espectadores.
2. El audio del espectador se corta en iPhone tras una llamada o en app
   instalada. Mitigación: usar Safari; reconexión automática.
3. Un iPhone espectador, que no da permiso de cámara, no consigue conectar
   sin STUN. La teoría dice que conecta; sin fuente actual que lo confirme.
   Se comprueba en la prueba mínima. Plan B: pedir permiso de micro al
   espectador solo para que exponga su IP local, sin enviar nada.
4. Los relés públicos no responden cuando un dispositivo reconecta de
   madrugada. Mitigación: varios relés a la vez.
5. Calor y batería del móvil cámara toda la noche.
6. Imagen pobre a oscuras: hace falta una luz tenue en la habitación.

## Aviso

Es una ayuda casera, no un dispositivo de seguridad certificado.
