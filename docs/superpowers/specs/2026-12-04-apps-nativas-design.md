# Apps nativas: iPhone primero, con un protocolo común para Android

Fecha: 2026-12-04. Manu eligió: la web se queda como está; aparte, apps nativas que se
entienden entre sí en cualquier sistema operativo (camino A: dos apps nativas, Swift y Kotlin),
en este orden: iPhone (cámara y espectador), Android espectador, Android cámara.
Será la primera app móvil publicada a nombre de Dobra Tech Labs SL.

Investigación previa, con fuentes: `.superpowers/sdd/2026-12-04-app-movil/investigacion.md`
(fuera de git; lo que este diseño toma de ahí está escrito aquí).

Las marcas **[decisión de Manu]** y **[propuesta]** dicen de quién es cada cosa. Lo marcado
como propuesta lo he decidido yo y Manu puede corregirlo.

## Para qué

- Usar toda la cámara del iPhone en una habitación a oscuras. La web (y cualquier envoltorio de
  la web) solo puede pedir menos fotogramas por segundo; una app nativa fija exposición y
  sensibilidad y elige lente. **[decisión de Manu]**
- Estar en el App Store, y después en Google Play, a nombre de la empresa. **[decisión de Manu]**
- Que un espectador en un sistema operativo vea a una cámara en otro. **[decisión de Manu]**

## Objetivos

1. App de iPhone con los mismos dos papeles que la web: cámara y espectador.
2. Un protocolo entre apps escrito como especificación, con vectores de prueba, que Android pueda
   cumplir sin que la app de iPhone cambie.
3. Emparejar y conectar sin internet: ni relés ni ningún servidor, ni propio ni de terceros.
4. Vídeo y sonido solo por la red local, como hoy.
5. Las mismas garantías de aviso que la web: el espectador da la alarma si pierde la señal.

## Fuera de esta fase

- Que las apps hablen con la versión web. No se emparejan entre sí: una cámara de la app no se
  ve desde la web, ni al revés. **[decisión de Manu]**
- Android (fases 2 y 3). Aquí solo se decide lo que condiciona el protocolo.
- Funciones premium, compras, cuentas, ver desde fuera de casa, grabar, detección de llanto.
- Vídeo en ventana flotante (Picture in Picture) y alertas críticas de Apple.
- iPad con interfaz propia, Apple Watch, widgets.
- Nombre y marca definitivos: la app se construye con un nombre provisional en un solo sitio.

## Lo que sería un fracaso

- Que algo de vídeo o sonido salga de la red local, o que la app contacte con cualquier servidor.
- Un espectador que deja de recibir y no avisa.
- Que el modo noche nativo no se vea mejor que el de la web en la misma habitación. Es el motivo
  de todo el proyecto: se mide en la fase 0, antes de construir.
- Un móvil cámara que no aguanta una noche enchufado (calor, cierre de la app).
- Que Android obligue a cambiar el protocolo ya publicado en el App Store.
- Prometer seguridad: sigue siendo un apoyo, no un producto sanitario.

## Restricciones

- Sin servidores. Sin analítica, sin SDK de terceros salvo la librería de WebRTC.
- Swift, SwiftUI. Versión mínima: **iOS 16** **[propuesta]**: el móvil viejo que se deja de cámara
  suele ser un iPhone 8 o X, que no pasan de iOS 16; la librería de WebRTC pide iOS 15.
- WebRTC nativo con el paquete `stasel/WebRTC` (binarios de libwebrtc sin cambios, licencia BSD),
  fijado a una versión exacta.
- Español e inglés, con el glosario de `src/texts/es.ts` y `src/texts/en.ts`. Los textos que ya
  existen en la web se copian tal cual.
- El lenguaje visual es el de la web ("Lamparilla"): mismos colores, mismas pantallas, mismo
  orden. Los valores salen de `src/style.css`.
- Licencia y titular como el resto del repositorio (PolyForm Noncommercial 1.0.0, Dobra Tech
  Labs SL). **[propuesta]**: el código de las apps vive en este mismo repositorio, público, en
  `ios/` (y después `android/`). Si Manu prefiere las apps en un repositorio privado, cambia solo
  dónde se guarda.
- Hiper simple y minimalista: tres pantallas (inicio, cámara, espectador) y hojas.
- No se compila ni se prueba desde Windows: el trabajo se hace en el Mac.

## Enfoques considerados

| Enfoque | Qué es | Por qué sí o no |
|---|---|---|
| Envoltorio de la web (Capacitor) | La web dentro de una app | Descartado: la cámara es la misma de Safari, y Apple rechaza webs envueltas que ya funcionan en Safari. |
| Un solo código (Flutter, React Native) | Una interfaz para iOS y Android | Descartado: la cámara pasa por una capa que expone pocos controles; la parte nativa de cámara habría que escribirla igual. |
| Lógica compartida (Kotlin Multiplatform) | Protocolo escrito una vez | Descartado: una herramienta más para una app de tres pantallas. |
| **Dos apps nativas con un protocolo escrito** | Swift ahora, Kotlin después | **Elegido por Manu.** Control total de la cámara; el protocolo se apoya solo en estándares que existen en los dos sistemas. |

Para encontrarse:

| Enfoque | Por qué sí o no |
|---|---|
| Los relés públicos de la web (Trystero sobre Nostr) | Descartado: reescribirlo en Swift son 4–8 semanas, frágil, y mantiene servidores de terceros. |
| **Descubrimiento en la wifi (DNS-SD, lo que Apple llama Bonjour)** | **Elegido.** Sin internet. Existe en iOS (Network) y en Android (NsdManager). |

## El protocolo entre apps (versión 1)

La especificación completa es un entregable: `docs/protocolo-apps.md`, con vectores de prueba en
`docs/protocolo-apps-vectores.json`. Aquí están las decisiones; el detalle de bytes lo cierra quien
la escriba, dentro de estas decisiones.

### Emparejamiento

- El código de emparejamiento es como el de la web: 20 caracteres del alfabeto
  `abcdefghjkmnpqrstuvwxyz23456789`, creado en la cámara la primera vez con el generador
  criptográfico del sistema (unos 99 bits).
- Se comparte con un QR cuyo contenido es **un enlace `https` del dominio propio**, con el código
  y la versión del protocolo en el fragmento (la parte tras `#`, que no se envía a ningún
  servidor), como en la web. La app espectadora lo escanea desde dentro de la app; "Copiar enlace"
  y pegar el enlace en la app siguen existiendo, como hoy. Cuando el dominio tenga configurados
  los enlaces universales, la cámara del sistema abrirá la app con ese mismo QR, sin cambiar el
  formato. El dominio hace falta antes de publicar (también lo pide la cuenta de Apple); durante
  el desarrollo va uno provisional en una sola constante.
- El enlace lleva además una **pista de dirección**: la dirección local y el puerto de la cámara
  en ese momento (ver "Encontrarse").
- Cada dispositivo guarda el código en el llavero del sistema, solo en ese dispositivo (sin
  iCloud). "Desvincular este dispositivo" lo borra. No se guarda nada más, salvo ajustes de
  pantalla.
- Del código sale, con HKDF-SHA256, la **clave de casa** (secreta). No hay ningún identificador
  público derivado del código: en la wifi no se anuncia nada que distinga una casa de otra.

### Encontrarse

- La cámara anuncia en la wifi un servicio DNS-SD de tipo `_dtl-babymon._tcp` **[propuesta de
  nombre: neutro, no depende de la marca]**, con un nombre de instancia aleatorio en cada
  arranque y la versión del protocolo en el registro TXT. Escucha en un puerto TCP fijo del
  protocolo (si está ocupado, en el que dé el sistema).
- El espectador busca ese tipo y prueba el saludo con cada instancia que vea. Solo la cámara de
  su casa lo completa; las demás fallan al primer mensaje y se descartan. En una casa hay una.
- **Pista de dirección [propuesta].** Hay wifis que dejan hablar a los dispositivos entre sí pero
  no dejan pasar el descubrimiento (algunas mallas y routers entre 2,4 y 5 GHz). Para esas, el
  espectador prueba también, a la vez, la última dirección conocida de la cámara: la del QR la
  primera vez y, después, la de la última conexión que funcionó. El usuario no ve nada de esto.
  En redes de invitados o con aislamiento de clientes no funciona, igual que la web; se explica
  con el mismo texto de hoy.
- **Cámara duplicada.** Antes de anunciarse, la cámara busca como un espectador más. Si otra
  cámara completa el saludo con su misma clave, lo dice ("Ya hay otra cámara emitiendo con el
  mismo QR.") y no emite. Si dos arrancan a la vez, sigue la que tenga el identificador de
  ejecución menor. No se depende de cómo renombra cada sistema los servicios repetidos.

### Saludo cifrado

- Por la conexión TCP van mensajes con longitud delante. Los dos lados mandan primero un número
  aleatorio en claro; de la clave de casa y los dos números salen (HKDF-SHA256) dos claves de
  sesión, una por sentido. Todo lo demás va cifrado con AES-256-GCM y un contador por sentido.
- Quien no tiene el código no puede leer ni escribir nada válido: la conexión se cierra al primer
  mensaje que no se descifra. Un mensaje grabado de otra sesión no vale.
- Las dos claves de sesión van ligadas al lado de la conexión (quien llama o quien escucha) en
  la etiqueta de HKDF, y los dos números aleatorios entran siempre en el mismo orden (quien
  llama, quien escucha). Así un
  mensaje devuelto a quien lo mandó no vale. La especificación lo exige, no lo deja implícito.
- Se eligen HKDF-SHA256 y AES-GCM porque no piden librerías: están en CryptoKit, y en Android
  AES-GCM y HMAC-SHA256 son de la plataforma (HKDF se escribe sobre HMAC en unas líneas). No se
  usa TLS con clave compartida: en Android no hay soporte utilizable.
- Dentro van mensajes JSON: presentación (papel, identificador aleatorio de esta ejecución,
  versión, sistema) y la oferta y la respuesta de WebRTC, con los candidatos dentro.
- Una versión de protocolo que el otro lado no entiende se dice en pantalla ("Actualiza la app en
  los dos dispositivos"), no se queda buscando.

### Vídeo y sonido

- WebRTC. La cámara hace la oferta (solo envía: una pista de vídeo y una de audio); el espectador
  responde (solo recibe). Una conexión por espectador.
- Sin servidores ICE. Solo candidatos de tipo host con dirección de red local, con las mismas
  reglas que `src/lan.ts` (direcciones privadas, de enlace local y de la misma red IPv6). Si la
  ruta elegida no es local, se cierra. La píldora "Solo red local" y su línea de diagnóstico se
  mantienen.
- Vídeo en H.264 con VP8 como alternativa (hay Android sin H.264 por hardware), audio en Opus.
  1280×720, 15 fotogramas por segundo de día.
- Hasta **3 espectadores a la vez** **[propuesta]**: cada uno cuesta una codificación más en el
  móvil cámara. Al cuarto se le dice que está completo.

### Control

- Conectados, la conexión TCP se cierra. El control va por un canal de datos de WebRTC, en JSON:
  - la cámara manda un **latido cada 2 s** con su estado: si emite, por qué no, modo noche
    aplicado, lente, si solo hay sonido;
  - el espectador puede pedir el modo noche; gana la última pulsación y todas las pantallas
    enseñan lo que la cámara ha aplicado de verdad, como hoy.
- Si la conexión se cae, el espectador vuelve a buscar la cámara en la wifi y repite el saludo.

## La app de iPhone

### Inicio

Igual que la web: "Espectador" y "Cámara", los tres pasos si no está vinculado, "¿Cómo funciona?",
"Privacidad", el aviso de que es un apoyo y "Desvincular este dispositivo". La hoja de privacidad
cambia una fila: ya no hay servidores de terceros; nada sale de la wifi.

Antes de la primera búsqueda o emisión, una pantalla corta explica el permiso de red local y
después lo provoca el sistema. Si se deniega, un mensaje claro con un botón a Ajustes.

### Cámara

Lo de hoy (vista previa, "Emitiendo", "Espectadores: n", QR la primera vez, "Girar", "Noche",
"Añadir", pantalla negra a los 10 s, vuelve a abrir la cámara sola si deja de emitir) más lo que
da la app:

- **Modo noche de verdad.** Baja a 5 fotogramas por segundo y fija exposición larga y
  sensibilidad alta dentro de lo que admite la cámara; activa el refuerzo de poca luz donde
  exista. Los valores concretos salen de la fase 0. No es visión nocturna y se sigue diciendo.
- **Lentes.** "Girar" recorre las que tenga el dispositivo: trasera, gran angular trasera (si
  hay), delantera. Los espectadores no se reconectan.
- **Pantalla.** La app impide el bloqueo automático y, con la pantalla atenuada, baja también el
  brillo real; lo devuelve al salir.
- **Calor.** Si el sistema avisa de temperatura alta, baja fotogramas por segundo y lo dice en la
  cámara y en los espectadores.
- **Solo sonido con la pantalla bloqueada.** Si se bloquea el móvil cámara, iOS corta el vídeo
  pero la app sigue enviando el sonido. Los espectadores lo enseñan como un estado propio ("Solo
  sonido · la cámara está bloqueada"), sin alarma. **[propuesta]**; depende de la fase 0. Si no
  funciona, bloquear la cámara se trata como hoy: la cámara se ha ido y salta la alarma.
  Bloqueada, la cámara debe seguir anunciándose y aceptando espectadores (uno que vuelve tras un
  corte de wifi, o uno nuevo). Si iOS no lo permite, solo mantiene a los que ya estaban, y un
  corte con la cámara bloqueada acaba en alarma; se dice en la ayuda.

### Espectador

Lo de hoy (buscando, "En directo", capa roja con motivo y alarma, "Silenciar alarma", barras de
sonido de 12 s, halo con el ruido, modo noche, pantalla completa, píldora de red) con estas
diferencias:

- No hace falta "Toca para ver": la app puede sonar sin un toque. El aviso de que es un apoyo se
  ve en el inicio y en la primera apertura del espectador.
- **El sonido sigue con la pantalla bloqueada o con la app en segundo plano.**
- **El espectador no usa el micrófono.** La sesión de sonido se configura solo para reproducir y
  por el altavoz: sin permiso de micrófono, sin punto naranja y sin salir por el auricular de
  llamada. La librería de WebRTC no lo hace así de serie; se comprueba en la fase 0.
- **La alarma también avisa fuera de la app**: si salta con la app en segundo plano, además de
  sonar deja un aviso local. El permiso de avisos se pide la primera vez que se entra al
  espectador.
- **Segundo plano sin trucos [propuesta].** iOS solo deja viva una app en segundo plano mientras
  suena algo. La app solo hace sonar lo que el usuario debe oír: el bebé y la alarma. No
  reproduce silencio para mantenerse viva (Apple lo rechaza). Consecuencias:
  - al perder la señal, la alarma empieza a sonar antes de cerrar la conexión, y mientras suena la
    app sigue buscando la cámara y vuelve sola a "En directo";
  - con la alarma silenciada y el móvil bloqueado, la app queda en pausa y no vuelve a conectar
    hasta que se abre. El aviso local ya ha quedado en la pantalla de bloqueo. Se dice en la ayuda;
  - buscar la cámara por primera vez exige tener la app abierta.
- Los plazos son los de la web: alarma a los 8 s sin latido, si la cámara dice que ha dejado de
  emitir, si la cámara se va, o si el sonido propio lleva 5 s parado (una llamada, otra app);
  30 s buscando sin encontrar se explica sin alarma.
- El deslizador de brillo de la web era un apaño para la falta de exposición. **[propuesta]**: no
  entra en la primera versión; se decide tras ver la imagen nocturna real.

## Android, lo que condiciona ahora

- El protocolo usa solo DNS-SD, TCP, HMAC-SHA256 (para HKDF), AES-GCM, JSON y WebRTC.
- La cámara de iPhone ofrece VP8 además de H.264.
- La presentación lleva el sistema y la versión, para poder dar mensajes claros.
- Los vectores de prueba son la forma de comprobar la app de Android contra la de iPhone sin
  tener las dos delante.
- Sin comprobar: que el descubrimiento de Android y el de iOS se vean en una wifi doméstica real.
  Es lo primero de la fase 2.

## Cómo se prueba

- **Núcleo en un paquete Swift sin interfaz** (`ios/Nucleo` o el nombre que elija quien lo haga):
  protocolo (marcos, claves, cifrado), filtro de red local, vigilancia del espectador (latidos,
  alarma, reanudación) y estados de la cámara. Con pruebas de unidad que se pasan con
  `swift test` en el Mac, sin simulador. Los casos de `tests/` de la web que cubren la misma
  lógica (`lan`, `monitor`, `status`, `house`) se trasladan.
- **Vectores de prueba** del protocolo: las pruebas de Swift los leen del JSON.
- **Prueba de ida y vuelta** sin wifi: cámara y espectador del núcleo conectados por TCP en la
  misma máquina, saludo completo, mensaje alterado rechazado, código distinto rechazado.
- **Lista de pruebas con dos iPhones**, como la del README, ampliada con: permiso de red local
  aceptado y denegado, bloqueo de la cámara, bloqueo del espectador, llamada entrante en el
  espectador, una noche entera.
- Lo que solo se ve en un dispositivo real se dice como no comprobado hasta que Manu lo pruebe.

## Fases

**Fase 0 — Pruebas de humo desechables, en dos iPhones reales.** Código de usar y tirar; solo
responde preguntas. Si alguna sale mal, se vuelve a este diseño antes de construir.

1. Descubrimiento en la wifi + TCP + WebRTC solo con candidatos host: ¿llega el vídeo? ¿Cómo y
   cuándo sale el aviso de red local? Si hay a mano una wifi en malla o un router que separe
   2,4 y 5 GHz, también ahí, con y sin la pista de dirección.
2. Modo noche: exposición manual a 5 fotogramas por segundo frente a la web en la misma
   habitación a oscuras. ¿Se ve mejor? ¿Qué valores? ¿Qué iPhones tienen refuerzo de poca luz?
3. Cámara bloqueada: ¿sigue llegando el sonido? ¿Sigue anunciándose y acepta a un espectador
   que se reconecta?
4. Espectador bloqueado 30 minutos: ¿sigue sonando? ¿Suena por el altavoz, sin pedir micrófono
   ni punto naranja? Al apagar la cámara, ¿salta la alarma y deja el aviso? Al encenderla de
   nuevo con la alarma sonando, ¿vuelve sola a "En directo"?
5. Una noche entera enchufado: calor y batería, en el iPhone más viejo que vaya a usarse de
   cámara. Si es un iPhone 8 o X, también con tres espectadores: puede obligar a bajar el máximo
   o la resolución en ese modelo.

**Fase 1 — App de iPhone**, cámara y espectador, con la especificación del protocolo cerrada.
Termina con una versión en TestFlight.

**Fase 2 — Android espectador.** **Fase 3 — Android cámara.** Cada una con su diseño.

## Lo que no es código y marca el calendario

- Cuenta de Apple Developer a nombre de la sociedad: número D-U-N-S, web pública y correo en un
  dominio de la empresa. 99 USD al año. Sin ella no hay TestFlight ni App Store.
- Para la ficha: nombre de la app, identificador de la app (no se puede cambiar después),
  política de privacidad pública y enlazada dentro de la app, categoría Estilo de vida, textos de
  permiso de cámara, micrófono, red local y avisos en los dos idiomas.
- Declaración de cifrado para exportación en App Store Connect: la app cifra con AES-GCM por su
  cuenta. Probablemente exenta; hay que confirmarlo al crear la ficha.
- Nada de esto bloquea la fase 0 ni empezar la fase 1: en los iPhones de Manu se instala desde
  Xcode.

## Decisiones que quedan para quien lo construya

- Estructura interna del proyecto de Xcode y nombres de módulos.
- Cómo se captura (el capturador de cámara de la librería configurando el dispositivo, o uno
  propio sobre AVFoundation) y cómo se pinta el vídeo.
- Formato exacto de los marcos, etiquetas de HKDF, tamaño de los números aleatorios y nombres de
  los campos JSON, dentro de lo decidido arriba y dejándolo escrito en la especificación.
- Cómo se suavizan los cambios de exposición y cómo se reparte entre duración y sensibilidad.
