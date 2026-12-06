# Android

Aquí va la app de Android del monitor de bebé. Por ahora solo está el **núcleo** (`core`): el
protocolo entre apps de `docs/protocolo-apps.md`, la conexión TCP, y el espectador y la cámara
enteros menos lo que es de Android (pantallas, WebRTC, búsqueda en la wifi), sin interfaz. Es Kotlin puro, así que se compila y se prueba en cualquier
ordenador, sin el SDK de Android, sin emulador y sin móvil. La app (pantallas, WebRTC, búsqueda en
la wifi) irá en un módulo `app` aparte.

Diseño: `docs/superpowers/specs/2026-12-04-apps-nativas-design.md`. El núcleo sigue, tarea a tarea,
lo que el plan pide al núcleo de Swift (`docs/superpowers/plans/2026-12-04-apps-nativas-fase0-y-nucleo.md`,
tareas 7 a 12), y añade la búsqueda de la cámara, el espectador y la cámara.

## Probarlo

Hace falta un JDK 17 o posterior (el de Android Studio vale). Gradle se descarga solo.

```sh
cd android
./gradlew test        # en Windows: gradlew.bat test
```

Todavía no hay CI para esto: las pruebas se pasan a mano.

## Qué hay en `core`

Paquete `dtl.babymon.core`, en `core/src/main/kotlin/`:

| Archivo | Qué es | Sección de la especificación |
|---|---|---|
| `PairingCode.kt` | El código de emparejamiento: crearlo sin sesgo y comprobarlo | 4 |
| `PairingLink.kt` | El enlace del QR: escribirlo y leer lo escaneado o pegado, con la pista de dirección | 4 |
| `Keys.kt` | Clave de casa y claves de sesión (HKDF-SHA256 sobre HMAC) | 6 |
| `Framing.kt` | Marcos con la longitud delante, el saludo en claro y el lector que junta marcos partidos | 5 y 6 |
| `SecureChannel.kt` | AES-256-GCM con un contador por sentido | 6 |
| `Messages.kt` | `hola`, `lleno`, `oferta`, `respuesta`, y `latido` y `noche` del canal `control` | 7 y 8 |
| `Session.kt` | El saludo entero de una conexión, sin red: bytes que entran, bytes que salen | 6 y 11 |
| `CameraArbiter.kt` | Cuál cede cuando hay dos cámaras con el mismo código | 10 |
| `LanAddress.kt`, `LanFilter.kt` | Solo red local: direcciones, candidatos, limpieza del SDP y la ruta elegida | 9 |
| `ProtocolV1.kt` | Los valores del protocolo y los motivos de cierre | 3 y 11 |
| `LanTransport.kt` | La conexión TCP con el saludo dentro y sus plazos, y la cámara escuchando | 6, 8 y 10 |
| `CameraSearch.kt` | El espectador buscando: prueba varias direcciones y se queda con la primera que completa el saludo | 8 y 10 |
| `ViewerEngine.kt` | El espectador entero, sin pantalla: busca, contesta la oferta, sigue los latidos, da la alarma y vuelve a buscar. WebRTC queda detrás de una interfaz | 8 a 10 |
| `CameraEngine.kt` | La cámara entera, sin pantalla: mira si ya hay otra cámara de la casa, escucha, acepta hasta 3 espectadores, manda ofertas y latidos, y cede si le toca. WebRTC, detrás de otra interfaz | 8 y 10 |
| `SignalMonitor.kt`, `LiveStatus.kt` | La vigilancia del espectador: latidos, sonido parado, qué se enseña y cuándo suena la alarma | 8 |

Lo que falta va en el módulo `app`, que aún no existe y ya necesita el SDK de Android:

- buscar en la wifi con `NsdManager` y dar cada dirección a `ViewerEngine.addressFound` (y, en la
  cámara, a `CameraEngine.cameraFound`, también después de anunciarse);
- anunciar la cámara (DNS-SD) en el puerto que da `CameraState.port`, y retirar el anuncio cuando
  es `null`;
- WebRTC: implementar `RtcFactory` (espectador: solo recibir) y `CameraRtcFactory` (cámara: solo
  enviar, con el canal `control`) con la librería, sin servidores ICE;
- la captura de la cámara y el micrófono, y decir su estado con `CameraEngine.update`;
- guardar el código y la última dirección de la cámara, solo en el dispositivo;
- las pantallas, los textos en español e inglés, el sonido y la alarma.

La conexión TCP solo llama a direcciones IP de la red local escritas en números, nunca a un
nombre, y la cámara solo acepta conexiones que vengan de la red local.

## Cómo se ha comprobado

- **Vectores** (`docs/protocolo-apps-vectores.json`): todos. Claves de casa y de sesión, marcos, los
  enlaces buenos y malos, y el saludo completo byte a byte en los dos sentidos. Los mensajes se
  escriben con los campos en el orden de la referencia, así que salen sus mismos bytes.
- **Pruebas de la web traducidas**: `tests/lan.test.ts`, `tests/monitor.test.ts` y
  `tests/status.test.ts`, con las mismas entradas y resultados. De la última quedan fuera los
  cuatro casos del botón "Toca para ver", que en la app no existe.
- **Conexiones de verdad**: la conexión TCP y la búsqueda se prueban con sockets reales en la misma
  máquina (`127.0.0.1`): saludo, oferta y respuesta, códigos distintos, otra versión, plazos,
  puerto ocupado. Repetidas 40 veces seguidas sin un fallo.
- **La cámara y el espectador, uno contra otro** (`EndToEndTest`): la conexión TCP de verdad y un
  WebRTC de mentira que une los dos lados. Encontrarse, verse en directo, el modo noche, el cuarto
  espectador, la alarma al parar la cámara y la vuelta sola. Es Kotlin contra Kotlin: no dice nada
  de si se entiende con el iPhone.
- **Casos del plan** ("En qué fijarse al revisar"): marcos partidos o pegados, longitud hostil,
  mensaje repetido, devuelto o fuera de orden, y enlaces pegados a mano.
- **Contra la referencia, una vez**: el enlace y las reglas de red local se han comparado con la
  implementación en TypeScript (`scripts/protocolo/reference.ts` y `src/lan.ts`) sobre 360 000
  entradas al azar, sin ninguna diferencia. Esa comparación no está en el repositorio.

**Sin comprobar:** nada de esto ha corrido en Android, ni en un emulador ni en un móvil; solo en la
JVM de un ordenador (Java 21). El cifrado usa `javax.crypto` y la red `java.net`, que existen en
los dos sitios. Tampoco se ha probado entre dos máquinas, ni contra la app de iPhone.

## Decisiones tomadas aquí (propuestas)

- **Paquete `dtl.babymon`**, neutro como el tipo de servicio del protocolo. No es el identificador
  de la app, que se decide con el nombre y no se puede cambiar después.
- **Una dependencia: `kotlinx-serialization-json`** (de JetBrains), solo para leer y escribir JSON.
  La JVM no trae JSON y el `org.json` de Android no es el mismo que se puede usar en las pruebas.
  Los tipos de cada campo se comprueban a mano.
- **Gradle 9.9.3 y Kotlin 2.5.0**, las versiones estables del 2026-12-06, fijadas en
  `gradle/wrapper/gradle-wrapper.properties` y `gradle/libs.versions.toml`.

## Por decidir antes del módulo `app`

- **Librería de WebRTC.** Google ya no publica la suya para Android. Las dos que se mantienen
  (`io.github.webrtc-sdk:android` y `io.getstream:stream-webrtc-android`) llevan cambios propios
  sobre libwebrtc; el diseño pedía binarios sin cambios, como en iPhone. Las dos tienen la misma
  API (`org.webrtc`), así que cambiar de una a otra es una línea.
- **Leer el QR.** Android no trae lector de QR: hace falta una librería (ZXing, o el lector de
  Google Play) o, de momento, solo pegar el enlace.
- **Versión mínima de Android** e **identificador de la app** (este no se puede cambiar después).

## Dudas de la especificación

Cosas que `docs/protocolo-apps.md` no cierra y que este núcleo ha tenido que decidir. Conviene
escribirlas en la especificación, con un vector, antes de hacer el núcleo de Swift:

- **`v` del `hola` que no es un entero.** Aquí, un número que vale un entero (`1`, `1.0`, `1e0`)
  es ese entero; si no es 1, versión distinta. Cualquier otra cosa (`"1"`, `1.5`, `null`) es un
  `hola` mal formado.
- **Latido sin `motivo`.** La especificación lo manda siempre (`"motivo":null`). Aquí, si falta, se
  lee como `null`, para no dar una alarma por una cámara que lo omite.
- **Mensajes antes o después del `hola`.** Un `t` desconocido antes del `hola` se ignora y se sigue
  esperando; un mensaje conocido que no es `hola` antes del `hola`, o un segundo `hola`, cierra.
- **`lleno`: cuándo reintenta el espectador.** La especificación dice que no enseguida; aquí, a los
  15 s (`ViewerEngine.FULL_RETRY_MS`).
- **Cada cuánto se reintenta una dirección que no contesta.** No lo dice; aquí, cada 3 s
  (`ViewerEngine.RETRY_MS`).
- **Cuánto busca una cámara a otra antes de anunciarse.** Dice "antes de anunciarse", no cuánto;
  aquí, 2 s (`CameraEngine.CHECK_MS`), y sigue comprobando después con cada instancia que ve.
- **`emitiendo` mientras se hace esa comprobación.** Aquí es `false` hasta que la cámara escucha:
  así la recién puesta cede ante la que ya emite, aunque tenga el `id` menor.
- **Un espectador que responde y cuyo WebRTC nunca conecta.** La especificación solo pone plazo a
  la respuesta. Aquí pierde el hueco a los 20 s (`CameraEngine.CONNECT_TIMEOUT_MS`), para que no
  se quede ocupado uno de los 3.
- **Espacio en blanco alrededor del enlace.** Se quita lo mismo que `trim()` de JavaScript,
  incluido U+FEFF, que es lo que hace la referencia (el plan ya lo tenía anotado).
