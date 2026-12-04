# Apps nativas: fase 0 (pruebas en iPhone) y núcleo del protocolo — Plan de implementación

> **Para quien lo ejecute con agentes:** SUB-SKILL OBLIGATORIA: superpowers:subagent-driven-development
> (recomendada para la parte 2) o superpowers:executing-plans (parte 1, con Manu delante). Los pasos
> usan casillas (`- [ ]`) para seguir el avance.

**Objetivo:** responder en dos iPhones reales las cinco preguntas de la fase 0 y dejar escrito y
probado el protocolo entre apps (especificación, vectores y núcleo Swift sin interfaz).

**Arquitectura:** la parte 1 es una app de pruebas desechable (`ios/Pruebas`) que no usa el protocolo
definitivo: solo mide. La parte 2 fija el protocolo v1 con una implementación de referencia en
TypeScript que genera los vectores, y un paquete Swift (`ios/MonitorCore`) sin interfaz ni WebRTC
que los cumple y se prueba con `swift test` en el Mac.

**Tecnología:** Swift 5.9+, SwiftUI, AVFoundation, Network, CryptoKit, XCTest, XcodeGen, paquete
`stasel/WebRTC`; TypeScript + Vitest (los del repositorio) para la referencia.

**Diseño:** `docs/superpowers/specs/2026-12-04-apps-nativas-design.md`. Léelo entero antes de
empezar: este plan lo da por leído.

**Lo que este plan no cubre:** la app de iPhone en sí (pantallas, captura, WebRTC, segundo plano).
Va en un segundo plan que se escribe con los resultados de la fase 0, porque de ellos dependen los
valores del modo noche, si existe "Solo sonido" y cómo se configura el sonido del espectador.

## Estado a 4 de diciembre de 2026

Hecho desde una máquina sin Mac, revisado y subido a `construccion`:

- **Tarea 6, completa.** `docs/protocolo-apps.md`, la referencia en `scripts/protocolo/`, los
  vectores y sus pruebas (`npm test`: 298 en verde).
- **Código de las tareas 1 a 5, escrito en su estado final** en `ios/Pruebas/` (léase
  `ios/Pruebas/LEEME.md`). Compila en GitHub Actions (`.github/workflows/ios.yml`, sin firma) y
  **no se ha ejecutado en ningún dispositivo**. En el Mac no hay que volver a escribirlo: se
  genera el proyecto, se instala y se hacen los pasos **[Manu]** de cada tarea, corrigiendo lo que
  falle. `docs/superpowers/specs/2026-12-04-fase0-resultados.md` es un esqueleto con todo
  "Pendiente".
- Añadidos que no estaban en las tareas: interruptor "Micrófono abierto sin espectadores" en la
  cámara (la prueba 3 se hace con él puesto y quitado; **antes de dejar la cámara en la
  habitación, comprobar de oído que por su altavoz no sale nada**), puerto fijo 48612, avisos de
  WebRTC en el registro, y en el espectador estadísticas de sonido y vídeo cada 10 s y las líneas
  "Vídeo parado" / "Vídeo vuelve tras X s".

Pendiente menor, anotado en las revisiones:

- App de pruebas: solo `EADDRINUSE` debería contar para los 5 intentos del puerto fijo; el filtro
  de avisos repetidos de WebRTC solo quita los idénticos seguidos; si en la primera instalación se
  tarda en contestar al aviso de red local, la conexión se corta una vez a los 15 s y reintenta
  (se ve en el registro e infla los segundos de la prueba 1.2).
- Protocolo: en la tabla de errores, la fila de versión distinta mezcla el saludo en claro con el
  `hola`; no dice qué pasa si `v` del `hola` no es un número; `trim()` de JavaScript quita U+FEFF y
  `whitespacesAndNewlines` de Swift no (resolverlo en la tarea 7, con un vector); las listas de
  valores de `motivo` y `lente` del latido se cierran en el segundo plan.

## Restricciones globales

- Sin servidores y sin red fuera de la wifi: ni la app de pruebas ni el núcleo contactan con nada
  de internet. `iceServers` siempre vacío.
- iOS 16 como mínimo. `swift-tools-version: 5.9`, plataformas `.iOS(.v16)` y `.macOS(.v13)`.
- Sin dependencias en `MonitorCore` (solo Foundation, CryptoKit, Network). La app de pruebas solo
  añade `https://github.com/stasel/WebRTC.git`, con `exact:` la etiqueta más reciente del
  repositorio el día que se haga; se apunta en el documento de resultados.
- Identificadores del código en inglés, comentarios en español, como el resto del repositorio.
- Commits en inglés, terminados en `Co-Authored-By: Claude <noreply@anthropic.com>`. Ningún otro
  identificador de modelo en nada que se suba.
- Rama `construccion`. Se hace `git push origin construccion` al acabar cada tarea. **No se toca
  `main`.**
- Nada privado al repositorio (es público): ni el identificador de equipo de Apple, ni nombres o
  números de serie de dispositivos, ni la wifi. Van en `ios/Pruebas/Local.xcconfig`, ignorado por git.
- Lo que solo se ve en un dispositivo real se escribe como "sin comprobar" hasta que Manu lo pruebe.
  Los pasos marcados **[Manu]** los hace Manu con los iPhones en la mano; el agente espera su
  respuesta y la copia tal cual al documento de resultados.

## En qué fijarse al revisar

Casos que el diseño implica y que es fácil dejar sin prueba. Cada uno tiene su prueba en la tarea
que se indica.

1. **Marcos partidos o pegados.** TCP entrega medio marco, o dos y medio, en una lectura: el lector
   devuelve solo marcos completos y conserva el resto (tarea 8).
2. **Longitud hostil.** Un marco que anuncia más de 65 536 bytes se rechaza al leer la cabecera, sin
   reservar memoria ni esperar el cuerpo (tarea 8).
3. **Mensaje repetido, devuelto o fuera de orden.** Un marco cifrado ya recibido, uno propio
   devuelto por el otro lado, o uno que se salta el contador, no se descifra y cierra la sesión
   (tareas 8 y 9).
4. **Enlace pegado a mano.** Con espacios, solo el fragmento, solo el código, con el código en la
   consulta (`?casa=`), con versión mayor, con una pista que no es de red local (tarea 7).
5. **Reanudar tras una pausa del sistema.** Avisos de reloj muy espaciados con y sin latidos en
   cola: ni alarma falsa ni prórroga sin fin (tarea 11; son casos ya escritos en la web).

---

# Parte 1 — Fase 0: pruebas desechables en dos iPhones

Código de usar y tirar: sin pruebas automáticas, sin cuidar la interfaz. Lo único que cuenta es
que mida bien y que el registro se pueda leer. Se borra cuando empiece el segundo plan.

### Tarea 1: preparar el Mac y los iPhones

**Archivos:**
- Crear: `ios/Pruebas/Local.xcconfig.ejemplo`, y añadir a `.gitignore`: `ios/**/.build/`,
  `ios/**/DerivedData/`, `ios/**/*.xcodeproj`, `ios/**/Local.xcconfig`

- [ ] **Paso 1: comprobar herramientas.** Ejecutar `xcodebuild -version`, `swift --version` y
  `xcodegen --version` (si falta: `brew install xcodegen`). Esperado: los tres responden.
- [ ] **Paso 2 [Manu]: cuenta y dispositivos.** En Xcode > Settings > Accounts, una cuenta de Apple
  con su equipo personal. En cada iPhone: Ajustes > Privacidad y seguridad > Modo de desarrollador
  activado, y conectado al Mac por cable una vez para confiar en él.
- [ ] **Paso 3: ver los dispositivos.** `xcrun devicectl list devices`. Esperado: los dos iPhones,
  "available". Si la sintaxis ha cambiado, `xcrun devicectl help`.
- [ ] **Paso 4: `Local.xcconfig.ejemplo`** con dos líneas, `DEVELOPMENT_TEAM = XXXXXXXXXX` y
  `BUNDLE_PREFIX = com.example`. **[Manu]** lo copia a `Local.xcconfig` con su equipo y un prefijo.
- [ ] **Paso 5: commit** (`Phase 0: Mac setup notes and ignore rules`) y push.

### Tarea 2: app de pruebas y prueba 1 (encontrarse y conectar)

**Archivos:**
- Crear: `ios/Pruebas/project.yml` (XcodeGen: app `Pruebas`, iOS 16, `Local.xcconfig`, paquete WebRTC)
- Crear: `ios/Pruebas/Pruebas/Info.plist` con `NSCameraUsageDescription`,
  `NSMicrophoneUsageDescription`, `NSLocalNetworkUsageDescription`,
  `NSBonjourServices = [_dtl-babymon._tcp]`, `UIBackgroundModes = [audio]`, `UIFileSharingEnabled`
- Crear en `ios/Pruebas/Pruebas/`: `PruebasApp.swift`, `Log.swift`, `Signaling.swift`, `Rtc.swift`,
  `CameraScreen.swift`, `ViewerScreen.swift`

**Interfaces (produce, para las tareas 3–5):**
- `Log.shared.add(_ line: String)`: añade `HH:mm:ss.SSS línea` a una lista visible en pantalla y a
  `Documents/registro.txt`; botón "Compartir registro".
- `Signaling`: la cámara abre `NWListener` en TCP y lo anuncia como `_dtl-babymon._tcp`; el
  espectador busca con `NWBrowser` **o** conecta a una dirección `host:puerto` escrita a mano.
  Intercambio en claro, una línea JSON por mensaje: `{"type":"offer"|"answer","sdp":"…"}`. Sin
  goteo de candidatos: cada lado espera a que termine la recogida (máximo 2 s) y manda el SDP.
- `Rtc`: `RTCPeerConnection` con `iceServers = []`, plan unificado; la cámara envía vídeo
  (1280×720, 15 fps, cámara trasera) y audio, y crea un canal de datos `control` por el que manda
  `{"t":"latido"}` cada 2 s; el espectador solo recibe y apunta cada latido que llega tarde (más de
  3 s desde el anterior).
- Pantalla inicial con dos botones: "Cámara" y "Espectador".

- [ ] **Paso 1: escribir el proyecto** con lo anterior. Todo lo que pase se apunta en `Log`:
  estados de `NWListener`/`NWBrowser`/`NWConnection` (con el error completo), cada SDP (solo sus
  líneas `a=candidate`), estados de ICE y de la conexión, y el par elegido (de `statistics`:
  tipo y dirección local y remota).
- [ ] **Paso 2: compilar.** `cd ios/Pruebas && xcodegen && xcodebuild -scheme Pruebas
  -destination 'generic/platform=iOS' -derivedDataPath .build -allowProvisioningUpdates build`.
  Esperado: `BUILD SUCCEEDED`.
- [ ] **Paso 3: instalar en los dos iPhones.** `xcrun devicectl device install app --device <id>
  .build/Build/Products/Debug-iphoneos/Pruebas.app` para cada uno.
- [ ] **Paso 4 [Manu]: prueba 1.** iPhone A "Cámara", iPhone B "Espectador", misma wifi. Anotar:
  1. ¿Sale el aviso de red local? ¿En cuál, y en qué momento (al abrir, al pulsar el botón)?
  2. ¿Llega el vídeo? ¿Se oye? Segundos desde pulsar "Espectador" hasta la primera imagen.
  3. En B, denegar la red local (Ajustes > Privacidad > Red local) y repetir: ¿qué pasa?
  4. Con la red local denegada en B, escribir a mano la dirección de A: ¿conecta?
  5. Si hay a mano una wifi en malla o un router con 2,4 y 5 GHz separados: repetir 2 con cada
     iPhone en una banda; si no se encuentran, probar con la dirección a mano.
  Después, "Compartir registro" en los dos y pasar los archivos al Mac.
- [ ] **Paso 5: leer los registros** y apuntar en el documento de resultados (tarea 5): tipos de
  candidato vistos (¿solo `host`? ¿direcciones IP reales?), par elegido, error exacto con el permiso
  denegado.
- [ ] **Paso 6: commit** (`Phase 0 spike: discovery, plain signaling and LAN-only WebRTC`) y push.

### Tarea 3: prueba 2 (modo noche de verdad)

**Archivos:**
- Modificar: `ios/Pruebas/Pruebas/Rtc.swift`, `CameraScreen.swift`
- Crear: `ios/Pruebas/Pruebas/Exposure.swift`

**Interfaces:**
- Consume: `Rtc` y `Log` de la tarea 2.
- Produce: `Exposure.apply(device: AVCaptureDevice, fps: Int, duration: CMTime?, iso: Float?)`
  (`nil` = automático) y `Exposure.describe(device:) -> String` con, del formato activo:
  ISO mínimo y máximo, duración de exposición máxima, `isLowLightBoostSupported`, y la lista de
  lentes traseras disponibles (`AVCaptureDevice.DiscoverySession`).

- [ ] **Paso 1: controles en la pantalla de cámara:** selector de lente; fps (15, 10, 5, 3);
  duración (auto, 1/30, 1/15, 1/8, 1/5, 1/3 s, limitada a 1/fps); ISO (auto, 25 %, 50 %, 75 %,
  100 % del rango); interruptor de refuerzo de poca luz. Cada cambio se apunta en `Log` con lo
  pedido y lo que el dispositivo dice después (`exposureDuration`, `iso`, fps reales). Al entrar,
  se apunta `Exposure.describe` de cada lente.
- [ ] **Paso 2: compilar e instalar** (comandos de la tarea 2). Esperado: `BUILD SUCCEEDED`.
- [ ] **Paso 3 [Manu]: prueba 2.** Habitación a oscuras como la del bebé (la luz que haya de
  verdad por la noche), un muñeco o una almohada a la distancia real de la cuna. En el espectador,
  captura de pantalla de cada caso, con la misma cámara en el mismo sitio:
  1. la web de hoy con "Modo noche";
  2. app, automático a 15 fps;
  3. app, 5 fps, 1/5 s, ISO 50 %;
  4. app, 5 fps, 1/5 s, ISO 100 %;
  5. app, 3 fps, 1/3 s, ISO 75 %;
  6. el mejor de los anteriores con refuerzo de poca luz, si el dispositivo lo tiene;
  7. el mejor de los anteriores con la lente gran angular, si la tiene.
  Para cada uno: ¿se distingue la forma?, ¿se vería si se mueve?, ¿el ruido molesta?
  Pregunta que decide el proyecto: **¿el mejor caso de la app se ve claramente mejor que el 1?**
- [ ] **Paso 4: apuntar** en resultados la tabla, las capturas (en `docs/img/fase0/`, sin nada
  personal a la vista) y los valores de `Exposure.describe` por modelo de iPhone.
- [ ] **Paso 5: commit** (`Phase 0 spike: manual exposure and lens controls`) y push.

### Tarea 4: pruebas 3 y 4 (pantalla bloqueada en cámara y en espectador)

**Archivos:**
- Modificar: `ios/Pruebas/Pruebas/Rtc.swift`, `ViewerScreen.swift`, `CameraScreen.swift`
- Crear: `ios/Pruebas/Pruebas/AudioSetup.swift`, `Alarm.swift`

**Interfaces:**
- Consume: lo de las tareas 2 y 3.
- Produce: `AudioSetup.viewer()` — antes de crear la fábrica de WebRTC, sesión de audio en
  categoría `.playback`, sin entrada (a través de `RTCAudioSession`/`RTCAudioSessionConfiguration`);
  `AudioSetup.camera()` — `.playAndRecord`. `Alarm.start()` / `Alarm.stop()`: un tono en bucle con
  `AVAudioPlayer` y un aviso local (`UNUserNotificationCenter`) con el texto "Sin señal".

- [ ] **Paso 1: espectador.** Al entrar pide permiso de avisos. Si pasan 8 s sin latido:
  `Alarm.start()` **antes** de cerrar la conexión, y vuelve a buscar la cámara; al reconectar,
  `Alarm.stop()`. Se apunta en `Log`: permiso de micrófono (¿lo ha pedido el sistema?), ruta de
  salida (`AVAudioSession.currentRoute`), interrupciones y cambios de ruta, paso a segundo plano y
  vuelta, cada alarma y cada reconexión, con la hora.
- [ ] **Paso 2: cámara.** Se apuntan: paso a segundo plano y vuelta, interrupciones de la sesión de
  captura (`AVCaptureSession.wasInterruptedNotification`, con el motivo), estado del `NWListener`,
  y cada espectador que entra o sale.
- [ ] **Paso 3: compilar e instalar.** Esperado: `BUILD SUCCEEDED`.
- [ ] **Paso 4 [Manu]: prueba 3, cámara bloqueada.** A emite, B mira. Bloquear A.
  1. En B: ¿sigue el sonido? ¿Qué hace la imagen (congelada, negra)? Dejarlo 10 minutos.
  2. Con A bloqueado, cerrar del todo la app en B y volver a abrir "Espectador": ¿conecta?
  3. Desbloquear A: ¿vuelve el vídeo solo? ¿En cuántos segundos?
  4. ¿Se ve en A el punto naranja del micrófono mientras está bloqueado?
- [ ] **Paso 5 [Manu]: prueba 4, espectador bloqueado.** A emite, B mira.
  1. Al entrar en B: ¿pide el micrófono? ¿Sale el punto naranja? ¿Suena por el altavoz o por el
     auricular de llamada?
  2. Bloquear B 30 minutos: ¿sigue sonando todo el rato?
  3. Con B bloqueado, cerrar la app en A: ¿suena la alarma en B? ¿Sale el aviso en la pantalla de
     bloqueo? ¿En cuántos segundos?
  4. Con la alarma sonando y B bloqueado, abrir "Cámara" en A: ¿vuelve el sonido del bebé solo?
  5. Con B mirando, llamar a B desde otro teléfono, colgar: ¿vuelve el sonido solo?
  Compartir los registros de los dos.
- [ ] **Paso 6: apuntar** en resultados cada respuesta y lo que digan los registros. Si el
  espectador ha pedido el micrófono con `.playback`, probar la alternativa (un dispositivo de audio
  propio que solo reproduce, `RTCAudioDevice`) y apuntar el resultado.
- [ ] **Paso 7: commit** (`Phase 0 spike: locked-screen audio, alarm and reconnection`) y push.

### Tarea 5: prueba 5 (una noche entera) y documento de resultados

**Archivos:**
- Modificar: `ios/Pruebas/Pruebas/CameraScreen.swift`
- Crear: `docs/superpowers/specs/2026-12-04-fase0-resultados.md`

- [ ] **Paso 1: registro de la noche.** La cámara impide el bloqueo automático
  (`isIdleTimerDisabled`), a los 10 s pone la pantalla en negro y baja `UIScreen.main.brightness`
  a 0 (lo devuelve al tocar), y apunta cada minuto: `ProcessInfo.thermalState`, nivel y estado de
  la batería, fps reales, número de espectadores.
- [ ] **Paso 2 [Manu]: prueba 5.** El iPhone más viejo que vaya a servir de cámara, enchufado, una
  noche entera con un espectador conectado (y, si es un iPhone 8 o X, una hora con tres
  espectadores). Por la mañana: ¿seguía emitiendo?, ¿estaba caliente al tacto?, registros.
- [ ] **Paso 3: escribir `2026-12-04-fase0-resultados.md`** con estas secciones, cada una con
  "Respuesta", "Cómo se comprobó" (dispositivos y versión de iOS, sin nombres ni números de serie)
  y "Sin comprobar":
  1. Encontrarse y conectar (aviso de red local, tiempos, candidatos, permiso denegado, pista de
     dirección, wifi difícil).
  2. Modo noche (tabla de los 7 casos, valores elegidos para la app, lentes, refuerzo de poca luz
     por modelo). **¿Mejor que la web? Sí / No.**
  3. Cámara bloqueada (sonido, reconexión, vuelta del vídeo). **¿Existe "Solo sonido"? Sí / No.**
  4. Espectador bloqueado (micrófono, altavoz, 30 minutos, alarma, reconexión, llamada).
     **Configuración de sonido que funciona.**
  5. Noche entera (calor, batería, cortes). **¿Hace falta bajar espectadores o resolución en algún
     modelo?**
  6. Versión del paquete WebRTC usada y tamaño de la app instalada.
- [ ] **Paso 4: commit** (`Phase 0: results`) y push.
- [ ] **Paso 5 [Manu]: decisión.** Con el documento delante: seguir, cambiar el diseño o parar. Si
  la respuesta de la sección 2 es "No", no se sigue sin hablarlo. **La parte 2 no empieza sin
  este sí.**

---

# Parte 2 — Protocolo v1 y núcleo Swift

Valores del protocolo v1, comunes a todas las tareas (y a Android más adelante):

| Qué | Valor |
|---|---|
| Código | 20 caracteres de `abcdefghjkmnpqrstuvwxyz23456789` |
| Tipo de servicio | `_dtl-babymon._tcp`, TXT `v=1`, nombre de instancia: 8 caracteres hexadecimales al azar por arranque |
| Puerto | TCP 48612; si está ocupado, el que dé el sistema |
| Marco | longitud de la carga en 4 bytes, sin signo, orden de red; después la carga. Máximo 65 536 bytes de carga |
| Saludo en claro | carga de 37 bytes: `44 54 4C 42` ("DTLB"), versión `01`, 32 bytes al azar |
| Clave de casa | HKDF-SHA256, 32 bytes: material = código en UTF-8, sal = `dtl-babymon/v1`, info = `house-key` |
| Claves de sesión | HKDF-SHA256, 32 bytes: material = clave de casa, sal = azar de quien llama seguido del azar de quien escucha (64 bytes), info = `c2s` (de quien llama a quien escucha) o `s2c` |
| Cifrado | AES-256-GCM; nonce de 12 bytes = 4 bytes a cero + contador de 8 bytes en orden de red, que empieza en 0 y sube de uno en uno por sentido; datos asociados = `44 54 4C 42 01`; la carga del marco es el texto cifrado seguido de la etiqueta de 16 bytes |
| Mensajes | JSON en UTF-8 con el campo `t`. Un `t` desconocido se ignora |
| Plazo del saludo | 5 s; pasado, se cierra |

Orden del saludo: quien llama manda su saludo en claro; quien escucha responde con el suyo; quien
llama manda `hola` cifrado; quien escucha lo descifra y responde con su `hola` cifrado. Quien
escucha no manda nada cifrado hasta haber descifrado el `hola` del otro. Si las versiones del
saludo en claro no coinciden, los dos cierran y lo dicen en pantalla.

Mensajes por TCP: `{"t":"hola","papel":"camara"|"espectador","id":"<16 hex>","v":1,"so":"ios"|"android","emitiendo":true|false}`
(`emitiendo` solo lo manda una cámara); `{"t":"lleno"}`; `{"t":"oferta","sdp":"…"}`;
`{"t":"respuesta","sdp":"…"}`. Sin goteo: los candidatos van dentro del SDP.

Mensajes por el canal de datos `control` (lo crea la cámara, ordenado y fiable):
`{"t":"latido","emite":true,"motivo":null,"noche":false,"lente":"trasera","soloSonido":false,"calor":false}`
cada 2 s; `{"t":"noche","on":true}` del espectador a la cámara.

Dos cámaras con el mismo código: cede (deja de emitir y lo dice) la que no está emitiendo si la
otra sí; si las dos emiten o ninguna, la de `id` mayor (comparado como texto).

Enlace del QR: `<base>#casa=<código>&v=1&en=<IPv4>:<puerto>`. `en` es opcional.

Valores de comprobación, calculados con una implementación independiente (Node, WebCrypto):

- Código `abcdefghjkmnpqrstuvw` → clave de casa
  `9c7a840c21ea123cbde2027ce3cb4db8be0a65257f7a30a1935d7bb7db0abb07`
- Con azar de quien llama `00 01 … 1f` y de quien escucha `20 21 … 3f`:
  `c2s` = `c5e6d0b2091654678623d7289bc0eeaf3529838b572a417c05ed3fa22b34cffd`,
  `s2c` = `ac14b914632cbd941e6de6f875dd2434301903c5398d644ac4f86a1b4873a2df`
- Primer mensaje de quien llama (contador 0), texto
  `{"t":"hola","papel":"espectador","id":"0123456789abcdef","v":1,"so":"ios"}` (74 bytes) → carga
  de 90 bytes que empieza por `9039beda2dbb66e1` y termina en `c11fa5e23dcf09`; marco de 94 bytes
  con cabecera `0000005a`.

### Tarea 6: especificación, implementación de referencia y vectores

No necesita Mac: se puede hacer en cualquier máquina con Node.

**Archivos:**
- Crear: `docs/protocolo-apps.md`
- Crear: `scripts/protocolo/reference.ts`, `scripts/protocolo/vectors.ts` (puro:
  `buildVectors(): Promise<Vectors>`, con azares fijos, siempre el mismo resultado)
- Crear: `scripts/protocolo/write.mjs` (escribe el JSON; es `.mjs` porque el proyecto no tiene los
  tipos de Node, como `scripts/relays/check.mjs`)
- Crear: `docs/protocolo-apps-vectores.json` (lo escribe `write.mjs`, con sangría de 2 espacios)
- Crear: `tests/protocolo.test.ts`
- Modificar: `package.json` (script `"protocolo:vectores": "node scripts/protocolo/write.mjs"`) y
  `tsconfig.json` (`"resolveJsonModule": true`, para que la prueba importe el JSON)

**Interfaces (produce):**
- `reference.ts`: `houseKey(code: string): Promise<Uint8Array>`;
  `sessionKeys(house, clientNonce, serverNonce): Promise<{ c2s: Uint8Array; s2c: Uint8Array }>`;
  `clearHello(nonce): Uint8Array`; `frame(payload): Uint8Array`;
  `seal(key, counter: bigint, plaintext): Promise<Uint8Array>`;
  `open(key, counter: bigint, sealed): Promise<Uint8Array>` (rechaza si no es auténtico).
  Solo `crypto.subtle`, sin dependencias.
- `docs/protocolo-apps-vectores.json`: `{ "version": 1, "houseKey": [{code, key}],
  "sessionKeys": [{houseKey, clientNonce, serverNonce, c2s, s2c}],
  "frames": [{key, counter, plaintext, frame}],
  "handshake": {code, clientNonce, serverNonce, clientHello, serverHello,
  bytesClientToServer, bytesServerToClient},
  "links": [{text, code, hint}], "badLinks": [{text, error}] }`, con los bytes en hexadecimal.
  Al menos 3 códigos, 2 juegos de claves, 4 marcos (contadores 0, 1, 2 y 4 294 967 296) y el
  saludo completo de un espectador con una cámara.

- [x] **Paso 1: prueba que falla.** `tests/protocolo.test.ts`:
  - `houseKey('abcdefghjkmnpqrstuvw')` es el valor de comprobación de arriba;
  - `sessionKeys` con los azares `00…1f` y `20…3f` da `c2s` y `s2c` de arriba;
  - `frame(seal(c2s, 0n, texto))` mide 94 bytes, empieza por `0000005a9039beda` y
    `open(c2s, 0n, …)` devuelve el texto;
  - `open` con contador 1, con la clave `s2c` o con un byte cambiado, rechaza;
  - el JSON importado de `docs/protocolo-apps-vectores.json` es igual a `await buildVectors()`
    (si alguien cambia la referencia sin regenerar, falla).
- [x] **Paso 2:** `npm test -- protocolo`. Esperado: falla, no existe `reference.ts`.
- [x] **Paso 3: escribir `reference.ts`, `vectors.ts` y `write.mjs`**, y generar el JSON con
  `npm run protocolo:vectores`.
- [x] **Paso 4:** `npm test` y `npm run build`. Esperado: todo en verde (las 290 de antes más las
  nuevas).
- [x] **Paso 5: escribir `docs/protocolo-apps.md`**, en español, para quien haga la app de Android
  sin ver la de iPhone: la tabla de valores, el orden del saludo, cada mensaje con sus campos y
  quién lo manda, las reglas de red local (las de `src/lan.ts`), la regla de las dos cámaras, el
  formato del enlace, qué hacer ante cada error (versión distinta, no auténtico, marco demasiado
  grande, plazo) y cómo usar los vectores. Debe decir que el orden de los campos y los espacios
  del JSON son libres: quien recibe analiza JSON, no compara bytes. Nada de este plan ni del
  diseño se da por sabido.
- [x] **Paso 6: commit** (`App protocol v1: spec, reference implementation and test vectors`) y push.

### Tarea 7: paquete `MonitorCore`, código y enlace

**Archivos:**
- Crear: `ios/MonitorCore/Package.swift` (biblioteca `MonitorCore`, objetivo de pruebas
  `MonitorCoreTests` con los recursos `../../docs/protocolo-apps-vectores.json` copiados)
- Crear: `ios/MonitorCore/Sources/MonitorCore/PairingCode.swift`, `PairingLink.swift`,
  `LanAddress.swift`
- Probar: `ios/MonitorCore/Tests/MonitorCoreTests/PairingCodeTests.swift`, `PairingLinkTests.swift`,
  `Vectors.swift` (carga el JSON)

**Interfaces (produce):**
```swift
public enum PairingCode {
  public static let length = 20
  public static let alphabet = "abcdefghjkmnpqrstuvwxyz23456789"
  public static func generate() -> String            // SystemRandomNumberGenerator, sin sesgo
  public static func isValid(_ s: String) -> Bool
}
public struct AddressHint: Equatable, Sendable { public let host: String; public let port: UInt16 }
public enum PairingLinkError: Error, Equatable { case invalid, newerVersion(Int) }
public struct PairingLink: Equatable, Sendable {
  public let code: String
  public let hint: AddressHint?
  public init(code: String, hint: AddressHint?)
  public func text(base: URL) -> String
  public static func parse(_ text: String) -> Result<PairingLink, PairingLinkError>
}
public enum LanAddress { public static func isPrivate(_ address: String) -> Bool }  // reglas de src/lan.ts
```

- [ ] **Paso 1: pruebas que fallan.**
  - `generate()`: 1000 códigos, todos válidos y distintos; `isValid` rechaza 19 y 21 caracteres,
    y cualquiera con `i`, `l`, `o`, `0`, `1` o mayúsculas.
  - `text(base: https://example.invalid/app)` con código `abcdefghjkmnpqrstuvw` y pista
    `192.168.1.20:48612` es `https://example.invalid/app#casa=abcdefghjkmnpqrstuvw&v=1&en=192.168.1.20:48612`.
  - `parse`: el enlace entero, con espacios alrededor, solo el fragmento con y sin `#`, y el código
    solo, dan el mismo código; sin `v` vale como 1; `v=2` → `.newerVersion(2)`; el código en la
    consulta (`?casa=…`) → `.invalid`; `en` con una dirección pública (`8.8.8.8:1`), sin puerto o
    con puerto 0 → enlace válido con `hint == nil`.
  - Todos los `links` y `badLinks` de los vectores.
  - `LanAddress.isPrivate`: la primera tabla (`test.each`) de `tests/lan.test.ts`, fila a fila.
- [ ] **Paso 2:** `cd ios/MonitorCore && swift test`. Esperado: no compila, faltan los tipos.
- [ ] **Paso 3: implementar.**
- [ ] **Paso 4:** `swift test`. Esperado: todo pasa.
- [ ] **Paso 5: commit** (`MonitorCore: pairing code and pairing link`) y push.

### Tarea 8: claves, marcos y canal cifrado

**Archivos:**
- Crear en `Sources/MonitorCore/`: `ProtocolV1.swift`, `Keys.swift`, `Framing.swift`,
  `SecureChannel.swift`
- Probar: `Tests/MonitorCoreTests/KeysTests.swift`, `FramingTests.swift`, `SecureChannelTests.swift`

**Interfaces:**
- Consume: `Vectors` de la tarea 7.
- Produce:
```swift
public enum ProtocolV1 {
  public static let magic = Data([0x44, 0x54, 0x4C, 0x42])
  public static let version: UInt8 = 1
  public static let serviceType = "_dtl-babymon._tcp"
  public static let port: UInt16 = 48612
  public static let maxPayload = 65_536
  public static let nonceLength = 32
  public static let handshakeTimeout: TimeInterval = 5
}
public enum ProtocolError: Error, Equatable {
  case frameTooLarge, badHello, versionMismatch(theirs: UInt8), notAuthentic, notReady, timeout
}
public enum Keys {
  public static func houseKey(code: String) -> SymmetricKey
  public static func sessionKeys(house: SymmetricKey, clientNonce: Data, serverNonce: Data)
    -> (clientToServer: SymmetricKey, serverToClient: SymmetricKey)
}
public enum Framing { public static func frame(_ payload: Data) throws -> Data }
public struct FrameReader {
  public init()
  public mutating func append(_ bytes: Data) throws -> [Data]   // cargas completas, en orden
}
public struct Sealer { public init(key: SymmetricKey); public mutating func seal(_ plaintext: Data) throws -> Data }
public struct Opener { public init(key: SymmetricKey); public mutating func open(_ sealed: Data) throws -> Data }
```
  `Sealer` y `Opener` llevan cada uno su contador desde 0.

- [ ] **Paso 1: pruebas que fallan.**
  - Todos los `houseKey`, `sessionKeys` y `frames` de los vectores (el marco de contador
    4 294 967 296 se prueba avanzando el contador con un inicializador solo visible para pruebas).
  - `FrameReader`: un marco entregado byte a byte sale una sola vez, al llegar el último; dos
    marcos y medio en una entrega dan dos, y el tercero sale al llegar el resto; una cabecera
    `00 01 00 01` (65 537) lanza `.frameTooLarge` sin esperar más bytes; una carga vacía es válida.
  - `Framing.frame` con 65 537 bytes lanza `.frameTooLarge`.
  - `Opener`: abrir dos veces el mismo marco → la segunda `.notAuthentic`; abrir el segundo marco
    antes que el primero → `.notAuthentic`; un byte cambiado en cualquier posición → `.notAuthentic`;
    un marco sellado con `clientToServer` no se abre con `serverToClient`.
- [ ] **Paso 2:** `swift test`. Esperado: no compila.
- [ ] **Paso 3: implementar** con CryptoKit (`HKDF<SHA256>`, `AES.GCM`).
- [ ] **Paso 4:** `swift test`. Esperado: todo pasa.
- [ ] **Paso 5: commit** (`MonitorCore: keys, framing and sealed channel`) y push.

### Tarea 9: mensajes, sesión y árbitro de cámaras

**Archivos:**
- Crear en `Sources/MonitorCore/`: `Messages.swift`, `Session.swift`, `CameraArbiter.swift`
- Probar: `Tests/MonitorCoreTests/MessagesTests.swift`, `SessionTests.swift`,
  `CameraArbiterTests.swift`

**Interfaces:**
- Consume: todo lo de la tarea 8.
- Produce:
```swift
public enum Role: String, Codable, Sendable { case camera = "camara", viewer = "espectador" }
public struct Hello: Equatable, Sendable {
  public var role: Role; public var id: String; public var version: Int
  public var os: String; public var streaming: Bool?       // JSON: papel, id, v, so, emitiendo
}
public enum SignalMessage: Equatable, Sendable {
  case hello(Hello), full, offer(sdp: String), answer(sdp: String)   // t: hola, lleno, oferta, respuesta
  public func encoded() -> Data
  public static func decode(_ data: Data) throws -> SignalMessage?   // nil si `t` es desconocido
}
public struct Beat: Equatable, Sendable {
  public var streaming: Bool; public var reason: String?; public var night: Bool
  public var lens: String; public var audioOnly: Bool; public var hot: Bool
  // JSON: emite, motivo, noche, lente, soloSonido, calor
}
public enum ControlMessage: Equatable, Sendable {
  case beat(Beat), night(on: Bool)                                   // t: latido, noche
  public func encoded() -> Data
  public static func decode(_ data: Data) throws -> ControlMessage?
}
public final class Session {                       // sin red: bytes que entran, bytes que salen
  public enum Side { case client, server }
  public init(side: Side, houseKey: SymmetricKey, nonce: Data? = nil)   // nil = al azar
  public func start() -> Data                      // cliente: su saludo en claro; servidor: vacío
  public func receive(_ bytes: Data) throws -> (reply: Data, messages: [SignalMessage])
  public func send(_ message: SignalMessage) throws -> Data   // .notReady antes de tener claves
  public var isSecure: Bool { get }                // ya se ha descifrado un mensaje del otro lado
}
public enum CameraArbiter {
  public static func mustYield(me: (id: String, streaming: Bool),
                               other: (id: String, streaming: Bool)) -> Bool
}
```

- [ ] **Paso 1: pruebas que fallan.**
  - Cada mensaje: `decode(encoded())` devuelve el mismo; el JSON lleva exactamente los nombres de
    campo de arriba; `{"t":"otra-cosa"}` → `nil`; JSON roto o sin `t` → lanza.
  - Saludo de los vectores (el JSON propio puede ordenar los campos de otra forma, así que solo
    se compara byte a byte el saludo en claro): un `Session` cliente con `clientNonce` empieza por
    los primeros 41 bytes de `bytesClientToServer`; un `Session` servidor con `serverNonce`, al
    recibir `bytesClientToServer` entero, devuelve en `messages` el `clientHello` del vector y queda
    con `isSecure`; y un cliente que ha hecho `start()` y recibe `bytesServerToClient` entero
    devuelve el `serverHello` del vector.
  - Dos sesiones con el mismo código, pasándose los bytes en trozos de 1 byte: las dos terminan
    con `isSecure == true` y cada una recibe el `hola` de la otra.
  - Códigos distintos: el servidor lanza `.notAuthentic` al recibir el `hola` y no ha devuelto
    ningún byte cifrado (solo su saludo en claro).
  - Saludo en claro con versión `02` → `.versionMismatch(theirs: 2)`; con otra magia o con 36
    bytes → `.badHello`.
  - Reflejo: los bytes cifrados que manda el cliente, entregados al propio cliente → `.notAuthentic`.
  - `send` antes de recibir el saludo del otro → `.notReady`.
  - `mustYield`: yo sin emitir y la otra emitiendo → sí; yo emitiendo y la otra no → no; las dos
    emitiendo, mi `id` `"b…"` y el suyo `"a…"` → sí, y al revés no; ninguna emitiendo, igual que
    las dos emitiendo.
- [ ] **Paso 2:** `swift test`. Esperado: no compila.
- [ ] **Paso 3: implementar.** El servidor no llama a `Sealer` hasta haber abierto el `hola`.
- [ ] **Paso 4:** `swift test`. Esperado: todo pasa.
- [ ] **Paso 5: commit** (`MonitorCore: messages, handshake session and camera arbiter`) y push.

### Tarea 10: filtro de red local

**Archivos:**
- Crear: `Sources/MonitorCore/LanFilter.swift` (usa `LanAddress.isPrivate` de la tarea 7)
- Probar: `Tests/MonitorCoreTests/LanFilterTests.swift`

**Interfaces (produce):**
```swift
public enum RouteVerdict: Equatable, Sendable { case local, outside, unknown }
public enum LanFilter {
  public static func sameLink(_ a: String, _ b: String) -> Bool
  public static func isLanCandidate(_ candidate: String) -> Bool
  public static func filterSdp(_ sdp: String) -> String
  public static func remoteVerdict(local: String?, remote: String?) -> RouteVerdict
}
```
Es `src/lan.ts` traducido función a función, con el mismo comportamiento.

- [ ] **Paso 1: pruebas que fallan.** Traducir lo que queda de `tests/lan.test.ts` (la tabla de
  direcciones ya se tradujo en la tarea 7): los cuatro casos de candidatos, los dos de `filterSdp`
  con sus SDP completos, la tabla de `sameLink` y `remoteVerdict`, con los mismos nombres, entradas
  y resultados esperados.
- [ ] **Paso 2:** `swift test`. Esperado: no compila.
- [ ] **Paso 3: implementar.**
- [ ] **Paso 4:** `swift test`. Esperado: todo pasa.
- [ ] **Paso 5: commit** (`MonitorCore: LAN-only candidate and SDP filter`) y push.

### Tarea 11: vigilancia del espectador

**Archivos:**
- Crear en `Sources/MonitorCore/`: `SignalMonitor.swift`, `AudioWatch.swift`, `LiveStatus.swift`,
  `AlarmLatch.swift`
- Probar: `Tests/MonitorCoreTests/SignalMonitorTests.swift`, `LiveStatusTests.swift`

**Interfaces (produce):**
```swift
public enum SignalState: Equatable, Sendable { case searching, live, lost }
public enum LostReason: String, Equatable, Sendable {
  case noBeat = "sin-latido", cameraStopped = "camara-parada", cameraLeft = "camara-salio",
       soundStopped = "sonido-parado"
}
public final class SignalMonitor {
  public static let beatTimeout: TimeInterval = 8, searchTimeout: TimeInterval = 30
  public static let resumeGap: TimeInterval = 3, resumeGrace: TimeInterval = 5
  public init(now: @escaping () -> TimeInterval)
  public var state: SignalState { get }; public var reason: LostReason? { get }
  public var cameraId: String? { get }
  public var searchingTooLong: Bool { get }; public var cameraStopped: Bool { get }
  public func onChange(_ handler: @escaping (SignalState, LostReason?) -> Void)
  public func cameraJoined(_ peerId: String); public func peerLeft(_ peerId: String)
  @discardableResult public func streamArrived(_ peerId: String) -> Bool
  public func beat(_ peerId: String, streaming: Bool); public func tick()
}
public final class AudioWatch {
  public static let lostAfter: TimeInterval = 5, okAfter: TimeInterval = 2
  public init(now: @escaping () -> TimeInterval)
  public func reset(); public func audible(_ on: Bool); public func silentFor() -> TimeInterval
}
public enum StatusText: Equatable, Sendable { case none, searching, live, noSound }
public struct LiveInput { public var state: SignalState; public var reason: LostReason?
  public var hasStream: Bool; public var started: Bool; public var audible: Bool
  public var silentFor: TimeInterval; public var searchingTooLong: Bool; public var cameraStopped: Bool }
public struct LiveView: Equatable { public var status: StatusText; public var lost: Bool
  public var reason: LostReason?; public var alarm: Bool; public var longSearch: Bool
  public var info: LostReason? }
public func liveStatus(_ input: LiveInput) -> LiveView
public final class AlarmLatch { public init()
  public func update(_ key: LostReason?) -> Bool; public func silence(); public var silenced: Bool { get } }
```
Es `src/viewer/monitor.ts` y `src/viewer/status.ts` traducidos, con dos diferencias: los textos no
se resuelven aquí (salen `StatusText` y `LostReason`; la app pone las palabras) y no existe el botón
"Toca para ver" (sin `needsTap` ni `tap`).

- [ ] **Paso 1: pruebas que fallan.** Traducir caso a caso, con los mismos nombres, tiempos y
  resultados: los 27 casos de `tests/monitor.test.ts` y los 19 de `tests/status.test.ts`, salvo
  estos cuatro, que dependen del toque y se dejan fuera con un comentario que lo diga: "en pausa y con el
  reintento rechazado…", "el primer play() rechazado…", "el botón «Toca para ver» solo sale…" y
  "un rechazo tardío de otro play()…". En "el texto del motivo nuevo" se comprueba el `LostReason`,
  no la frase.
- [ ] **Paso 2:** `swift test`. Esperado: no compila.
- [ ] **Paso 3: implementar.**
- [ ] **Paso 4:** `swift test`. Esperado: todo pasa.
- [ ] **Paso 5: commit** (`MonitorCore: viewer signal monitor, audio watch and alarm latch`) y push.

### Tarea 12: transporte por la red local

**Archivos:**
- Crear en `Sources/MonitorCore/`: `LanTransport.swift`
- Probar: `Tests/MonitorCoreTests/LanTransportTests.swift`

**Interfaces:**
- Consume: `Session`, `SignalMessage`, `Keys`, `ProtocolV1`.
- Produce:
```swift
public final class LanConnection {            // una conexión TCP con el saludo ya dentro
  public static func connect(host: String, port: UInt16, houseKey: SymmetricKey, hello: Hello,
                             queue: DispatchQueue) -> LanConnection
  public var onSecure: ((Hello) -> Void)?           // saludo completo: el `hola` del otro lado
  public var onMessage: ((SignalMessage) -> Void)?
  public var onClose: ((ProtocolError?) -> Void)?   // nil = cierre normal
  public func send(_ message: SignalMessage)
  public func close()
}
public final class LanListener {
  public init(houseKey: SymmetricKey, hello: @escaping () -> Hello, advertise: Bool, queue: DispatchQueue)
  public func start(port: UInt16) throws           // 0 = el que dé el sistema
  public var port: UInt16? { get }
  public var onConnection: ((LanConnection) -> Void)?   // ya con `onSecure` pendiente
  public func stop()
}
```
  Con `advertise: true` anuncia `ProtocolV1.serviceType` con TXT `v=1` y un nombre de instancia de
  8 caracteres hexadecimales al azar. El plazo de 5 s del saludo cierra con `.timeout`. La
  búsqueda (`NWBrowser`) queda para el segundo plan: no se puede probar sin wifi.

- [ ] **Paso 1: pruebas que fallan** (en `127.0.0.1`, puerto 0, `advertise: false`, con
  `XCTestExpectation`):
  - mismo código: los dos lados reciben `onSecure` con el `hola` del otro; una `oferta` de 20 000
    bytes mandada por el servidor llega igual al cliente;
  - códigos distintos: el cliente recibe `onClose(.notAuthentic)` o un cierre sin `onSecure`, y el
    servidor nunca llama a `onSecure`;
  - un cliente TCP que conecta y no manda nada: el servidor cierra a los 5 s (la prueba inyecta un
    plazo de 0,3 s con un inicializador solo visible para pruebas);
  - un cliente que manda 4 bytes `FF FF FF FF`: el servidor cierra con `.frameTooLarge`.
- [ ] **Paso 2:** `swift test`. Esperado: no compila.
- [ ] **Paso 3: implementar** sobre `NWListener` y `NWConnection`.
- [ ] **Paso 4:** `swift test`. Esperado: todo pasa, tres veces seguidas.
- [ ] **Paso 5: commit** (`MonitorCore: LAN transport with the encrypted handshake`) y push.

---

## Al terminar

- Parte 1: `docs/superpowers/specs/2026-12-04-fase0-resultados.md` con las cinco respuestas y la
  decisión de Manu.
- Parte 2: `npm test` en verde con los vectores; `swift test` en verde en `ios/MonitorCore`;
  `docs/protocolo-apps.md` legible por alguien que no ha visto nada más.
- Sin comprobar al terminar, y hay que decirlo: nada de la parte 2 ha corrido en un iPhone; el
  anuncio y la búsqueda del servicio en una wifi real solo se han visto en la app de pruebas.
- Siguiente plan (se escribe después): la app de iPhone. Pantallas, captura con los valores de la
  fase 0, WebRTC sobre `MonitorCore`, búsqueda y pista de dirección, llavero, sonido y segundo
  plano según la fase 0, textos en dos idiomas, lista de pruebas con dos iPhones y TestFlight.
