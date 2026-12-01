# Baby Monitor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Una web estática con la que un iPhone hace de cámara de bebé y el resto de dispositivos de casa lo ven y lo oyen, con el vídeo y el audio viajando solo por la wifi.

**Architecture:** Una página con tres pantallas (inicio, cámara, ver). Los dispositivos se encuentran con Trystero sobre relés Nostr, cifrando el saludo con un "código de casa"; el medio va por WebRTC directo con `iceServers: []`. La lógica que decide si hay señal (latidos, vigilancia de captura, nivel de ruido) vive en módulos puros con reloj inyectado, separados del DOM y de WebRTC.

**Tech Stack:** Vite 8, TypeScript, sin framework. `trystero@0.27.0` (fijado exacto) y `qrcode-generator@^2.0.4` empaquetados. Vitest 5 para unidad, `@playwright/test` para una prueba de humo de extremo a extremo. GitHub Pages con GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-01-baby-monitor-design.md`

## Global Constraints

- El medio solo por red local: `rtcConfig.iceServers` es siempre `[]`. Nunca usar `turnConfig` (añade STUN por defecto).
- Nada se carga en tiempo de ejecución desde terceros: ni CDNs, ni fuentes, ni analítica. Las únicas conexiones salientes son GitHub Pages y los relés Nostr de Trystero.
- El código de casa solo viaja en el fragmento de la URL (`#casa=…`), nunca en la query. Tras leerlo se borra de la barra de direcciones con `history.replaceState`.
- El `appId` de Trystero es `bm-casa-v1`: sin nombres ni datos personales.
- Objetivo mínimo: Safari de iOS 16.4. `build.target: 'safari16'`. También debe funcionar en Chrome y Firefox de escritorio.
- Interfaz en español, con los textos exactos de la tabla "Textos".
- Sin framework de UI. Cada pantalla es una función `mount(root, deps)` que devuelve `unmount()`.
- Ningún reinicio automático de reproducción con sonido sin un toque previo del usuario (iOS lo bloquea).
- API de Trystero 0.27 (comprobada en sus tipos): `joinRoom(config, roomId)`, `room.onPeerJoin(({peerId}) => …)`, `room.onPeerLeave(({peerId}) => …)`, `room.onPeerStream((stream, {peerId}) => …)`, `room.addStream(stream, {target})`, `room.replaceTrack(old, new)`, `room.makeAction<T>(ns)` → `{send(data, {target}), onMessage((data, {peerId}) => …)}`, `room.onError(({code, message}) => …)`, `room.getPeers()` → `Record<peerId, {connection: RTCPeerConnection | null}>`, `room.leave()`. Antes de la Tarea 2, leer `https://github.com/dmotz/trystero/blob/main/docs/media.md` para confirmar si `target` espera `peerId` o `userId`; este plan asume `peerId`.

## Textos

| Clave | Texto |
|---|---|
| título | Monitor de bebé |
| inicio sin código | Este dispositivo aún no conoce tu casa. |
| botón crear | Crear casa aquí (móvil cámara) |
| inicio ayuda | ¿Ya hay una cámara? Escanea su código QR con este dispositivo. |
| botones inicio | Cámara · Ver · Añadir dispositivo (QR) · Olvidar esta casa |
| cámara estado | Grabando · {n} viendo |
| cámara duplicada | Ya hay otra cámara en esta casa |
| sin wake lock | Este navegador no puede mantener la pantalla encendida. Desactiva el bloqueo automático en Ajustes. |
| ver inicio | Toca para ver |
| ver buscando | Buscando la cámara… |
| ver directo | En directo |
| ver sin señal | SIN SEÑAL |
| motivo `sin-latido` | La cámara no responde |
| motivo `camara-parada` | La cámara ha dejado de grabar |
| motivo `camara-salio` | La cámara se ha desconectado |
| botón alarma | Silenciar alarma |
| búsqueda larga | No encuentro la cámara. Comprueba que el móvil cámara está encendido con la web abierta, que hay internet y que los dos estáis en la misma wifi (las redes de invitados no sirven). |
| `NotAllowedError` | Permiso de cámara o micro denegado. Actívalo en Ajustes > Safari > Cámara y Micrófono y recarga. |
| `NotFoundError` | No encuentro cámara o micrófono en este dispositivo. |
| `NotReadableError` | Otra app está usando la cámara. Ciérrala y recarga. |
| otro error de captura | No puedo abrir la cámara: {name} |
| `peer-connect-failed` | No puedo conectar directamente con el otro dispositivo. ¿Estáis en la misma wifi? Las redes de invitados no sirven. |
| `relay-failed` | Sin conexión con los relés. Comprueba internet. |
| `decrypt-failed` | El código de casa no coincide. Vuelve a escanear el QR. |

## Review Focus

Condiciones que la spec implica y que más probablemente muerden en uso real. Cada una tiene su prueba en la tarea indicada.

1. **El iPhone cámara se bloquea o pasa a segundo plano y deja de mandar latidos.** Se espera alarma en los espectadores en 8 s. → Tarea 6, `sin latidos durante 8 s`.
2. **Un espectador abre la web sin código guardado (primera visita sin QR).** Se espera la pantalla de inicio con la ayuda de escanear, no una sala nueva ni una página en blanco. → Tarea 1 (`resolveCode` devuelve `null`) y Tarea 3 (prueba de humo).
3. **Permiso de cámara denegado o cámara ocupada.** Se espera un mensaje en español que diga cómo arreglarlo, no una pantalla negra. → Tarea 3, `captureErrorMessage`.
4. **No hay ruta entre dispositivos (wifi de invitados, sin internet).** Se espera, a los 30 s de búsqueda, el texto "búsqueda larga", sin alarma. → Tarea 6, `búsqueda larga`.
5. **Un segundo dispositivo entra en modo Cámara en la misma casa.** Se espera que los espectadores sigan con la primera cámara y que ambas cámaras avisen. → Tarea 6, `ignora una segunda cámara`, y Tarea 5.

## Estructura de archivos

```
index.html                 contenedor #app, sin scripts externos
vite.config.ts             base './', target safari16
src/main.ts                arranque: resuelve el código, cambia de pantalla
src/house.ts               código de casa: generar, validar, leer del fragmento, guardar
src/link.ts                envoltorio de Trystero: sala solo-LAN, roles, latidos
src/diag.ts                resumen de la ruta ICE elegida
src/texts.ts               los textos de la tabla
src/style.css
src/setup/screen.ts        inicio: crear casa, elegir modo, QR
src/camera/capture.ts      getUserMedia y mensajes de error
src/camera/watchdog.ts     detector de captura parada (puro)
src/camera/wakelock.ts     mantener la pantalla encendida
src/camera/screen.ts       pantalla del modo Cámara
src/viewer/monitor.ts      máquina de estados de la señal (pura)
src/viewer/alarm.ts        sonido de alarma
src/viewer/meter.ts        nivel de ruido
src/viewer/screen.ts       pantalla del modo Ver
tests/*.test.ts            unidad (Vitest, entorno node)
e2e/smoke.spec.ts          dos páginas Chromium con cámara falsa
.github/workflows/pages.yml
README.md
```

---

### Task 1: Proyecto y código de casa

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `.gitignore`, `index.html`, `src/main.ts` (solo importa el CSS), `src/style.css` (vacío), `src/house.ts`
- Test: `tests/house.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const CODE_LENGTH = 20
  export const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'   // sin i, l, o, 0, 1
  export function generateCode(): string
  export function isValidCode(s: unknown): s is string
  export function codeFromHash(hash: string): string | null        // acepta '#casa=<código>'
  export function shareUrl(pageUrl: string, code: string): string  // quita query y fragmento previos, añade '#casa=<código>'
  export type CodeStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  export const STORAGE_KEY = 'bm.casa'
  export function resolveCode(hash: string, store: CodeStore): string | null
  export function saveCode(store: CodeStore, code: string): void
  export function forgetCode(store: CodeStore): void
  ```

- [ ] **Step 1: Crear el proyecto a mano** (sin asistentes interactivos). `package.json` con `"type": "module"`, dependencias `trystero` en `0.27.0` exacto y `qrcode-generator@^2.0.4`; devDependencies `vite@^8`, `typescript`, `vitest@^5`. Scripts: `dev` = `vite`, `build` = `tsc --noEmit && vite build`, `preview` = `vite preview --port 4173 --strictPort`, `test` = `vitest run`. `vite.config.ts`: `base: './'`, `build.target: 'safari16'`. `tsconfig.json` estricto, `moduleResolution: 'bundler'`, `lib: ['ES2022','DOM','DOM.Iterable']`. `.gitignore`: `node_modules`, `dist`, `test-results`, `playwright-report`. `index.html` con `lang="es"`, `<title>Monitor de bebé</title>`, viewport `width=device-width, initial-scale=1, viewport-fit=cover`, `<div id="app">` y el módulo `src/main.ts`.

- [ ] **Step 2: Escribir las pruebas que fallan** en `tests/house.test.ts`

```ts
const mem = (init: Record<string, string> = {}) => {
  const m = new Map(Object.entries(init))
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }
}
const A = 'abcdefghjkmnpqrstuvw', B = 'xyz23456789abcdefghj'   // dos códigos válidos de 20

test('generateCode: 20 caracteres del alfabeto y distinto cada vez', () => {
  const a = generateCode(), b = generateCode()
  expect(a).toHaveLength(20)
  expect([...a].every(c => CODE_ALPHABET.includes(c))).toBe(true)
  expect(a).not.toBe(b)
})
test('isValidCode rechaza longitud, mayúsculas y caracteres ambiguos', () => {
  expect(isValidCode(A)).toBe(true)
  expect(isValidCode(A.slice(1))).toBe(false)
  expect(isValidCode(A.toUpperCase())).toBe(false)
  expect(isValidCode('l'.repeat(20))).toBe(false)
  expect(isValidCode(null)).toBe(false)
})
test('codeFromHash', () => {
  expect(codeFromHash(`#casa=${A}`)).toBe(A)
  expect(codeFromHash('')).toBeNull()
  expect(codeFromHash('#casa=<script>alert(1)</script>')).toBeNull()
  expect(codeFromHash(`#otra=${A}`)).toBeNull()
})
test('shareUrl usa fragmento y descarta query y fragmento previos', () => {
  expect(shareUrl('https://x.github.io/baby-monitor/?a=1#viejo', A)).toBe(`https://x.github.io/baby-monitor/#casa=${A}`)
})
test('resolveCode: sin fragmento ni guardado devuelve null', () => {
  expect(resolveCode('', mem())).toBeNull()
})
test('resolveCode: el fragmento válido gana y se guarda', () => {
  const s = mem({ [STORAGE_KEY]: B })
  expect(resolveCode(`#casa=${A}`, s)).toBe(A)
  expect(s.getItem(STORAGE_KEY)).toBe(A)
})
test('resolveCode: un fragmento inválido no pisa el guardado', () => {
  const s = mem({ [STORAGE_KEY]: B })
  expect(resolveCode('#casa=nope', s)).toBe(B)
  expect(s.getItem(STORAGE_KEY)).toBe(B)
})
test('resolveCode: un valor guardado corrupto se trata como ausente', () => {
  expect(resolveCode('', mem({ [STORAGE_KEY]: 'x' }))).toBeNull()
})
test('forgetCode borra', () => {
  const s = mem({ [STORAGE_KEY]: A }); forgetCode(s)
  expect(resolveCode('', s)).toBeNull()
})
```

- [ ] **Step 3: Ejecutar y ver que fallan.** Run: `npm install` y `npm test`. Expected: FAIL, `house.ts` no exporta nada.

- [ ] **Step 4: Implementar `src/house.ts`** con las firmas de arriba. `generateCode` usa `crypto.getRandomValues` con muestreo por rechazo (descartar bytes ≥ 248, luego `byte % 31`) para que la distribución sea uniforme.

- [ ] **Step 5: Ejecutar.** Run: `npm test` y `npm run build`. Expected: PASS, y `dist/` generado sin errores de tipos.

- [ ] **Step 6: Commit.** `git add -A && git commit -m "Scaffold project and house code"`

---

### Task 2: Enlace entre dispositivos (solo LAN)

**Files:**
- Create: `src/link.ts`
- Test: `tests/link.test.ts`

**Interfaces:**
- Consumes: `joinRoom` de `trystero`.
- Produces:
  ```ts
  export type Role = 'camera' | 'viewer'
  export type Beat = { captureOk: boolean; viewers: number }
  export const APP_ID = 'bm-casa-v1'
  export const RTC_CONFIG: RTCConfiguration = { iceServers: [] }
  export interface Link {
    onPeer(h: (peerId: string, role: Role) => void): void       // tras recibir su saludo
    onPeerGone(h: (peerId: string) => void): void
    onStream(h: (stream: MediaStream, peerId: string) => void): void
    onBeat(h: (beat: Beat, peerId: string) => void): void
    onError(h: (code: string) => void): void
    sendStream(stream: MediaStream, peerId: string): Promise<void>
    replaceTrack(oldTrack: MediaStreamTrack, newTrack: MediaStreamTrack): Promise<void>
    sendBeat(beat: Beat): void                                   // a todos
    connections(): RTCPeerConnection[]
    leave(): Promise<void>
  }
  export function joinHouse(code: string, role: Role, join?: typeof joinRoom): Link
  ```

- [ ] **Step 1: Escribir las pruebas que fallan** en `tests/link.test.ts`. Usan una sala falsa escrita a mano en el propio archivo: registra la configuración y el `roomId` recibidos, guarda los manejadores de `onPeerJoin`, `onPeerLeave`, `onPeerStream`, `onError`, y para cada `makeAction(ns)` guarda los envíos `{ns, data, target}` y permite entregar un mensaje entrante con `deliver(ns, data, peerId)`.

  Pruebas y sus aserciones:
  - `se une sin servidores ICE`: `config.appId === 'bm-casa-v1'`, `config.password === code`, `roomId === code`, `config.rtcConfig` es `{ iceServers: [] }` (con `toEqual`), y `'turnConfig' in config` es `false`.
  - `saluda con su rol a cada par que entra`: tras `onPeerJoin({peerId: 'p1'})`, los envíos contienen `{ns: 'hola', data: {role: 'camera'}, target: 'p1'}`.
  - `onPeer se dispara con el rol del saludo recibido`: `deliver('hola', {role: 'viewer'}, 'p1')` → el manejador recibe `('p1', 'viewer')`. Un saludo con rol desconocido (`{role: 'x'}`) no dispara nada.
  - `sendStream apunta solo a ese par`: llama a `room.addStream(stream, {target: 'p1'})`.
  - `los latidos llegan con el par que los envía`: `deliver('latido', {captureOk: true, viewers: 2}, 'cam')` → `onBeat` recibe ese objeto y `'cam'`. Un latido con forma inválida (`{captureOk: 'sí'}`) se descarta.
  - `onError entrega el código`: `room.onError` con `{code: 'peer-connect-failed'}` → manejador recibe `'peer-connect-failed'`.
  - `connections omite los pares sin conexión`: con `getPeers()` = `{a: {connection: pcA}, b: {connection: null}}` devuelve `[pcA]`.

- [ ] **Step 2: Ejecutar y ver que fallan.** Run: `npm test -- link`. Expected: FAIL, `joinHouse` no existe.

- [ ] **Step 3: Implementar `joinHouse`** en `src/link.ts`. Acciones de Trystero: `'hola'` (`{role}`) y `'latido'` (`Beat`). `relayConfig` se deja por defecto (5 relés a la vez). Todo lo que entra por una acción se valida antes de entregarlo.

- [ ] **Step 4: Ejecutar.** Run: `npm test`. Expected: PASS.

- [ ] **Step 5: Commit.** `git commit -am "Add LAN-only room link"` (añadiendo los archivos nuevos).

---

### Task 3: Pantallas mínimas y prueba de humo

El objetivo es la prueba mínima de conexión de la spec: crear casa, QR, cámara que envía, espectador que ve, y una línea de diagnóstico con la ruta elegida.

**Files:**
- Create: `src/texts.ts`, `src/diag.ts`, `src/camera/capture.ts`, `src/setup/screen.ts`, `src/camera/screen.ts`, `src/viewer/screen.ts`, `e2e/smoke.spec.ts`, `playwright.config.ts`
- Modify: `src/main.ts`, `src/style.css`, `package.json` (devDependency `@playwright/test`, script `test:e2e` = `playwright test --trace off`)
- Test: `tests/capture.test.ts`, `tests/diag.test.ts`, `e2e/smoke.spec.ts`

**Interfaces:**
- Consumes: todo lo de las Tareas 1 y 2.
- Produces:
  ```ts
  // src/texts.ts
  export const T: Record<string, string>            // claves y textos de la tabla "Textos"
  // src/camera/capture.ts
  export type Facing = 'environment' | 'user'
  export function captureConstraints(facing: Facing): MediaStreamConstraints
  export function startCapture(facing: Facing): Promise<MediaStream>
  export function captureErrorMessage(err: unknown): string
  // src/diag.ts
  export type Route = { local: string; remote: string; lanOnly: boolean }
  export function summarizeStats(reports: Iterable<Record<string, unknown>>): Route | null
  export function describeRoute(pc: RTCPeerConnection): Promise<Route | null>
  // pantallas
  export type Screen = (root: HTMLElement, deps: { code: string; go(to: 'setup' | 'camera' | 'viewer'): void }) => () => void
  ```
  La pantalla de inicio recibe además `code: string | null` y `setCode(code: string | null)`.

- [ ] **Step 1: Escribir las pruebas de unidad que fallan.**

```ts
// tests/capture.test.ts
test('la captura pide cámara trasera, 720p a 15 fps y audio sin supresión de ruido', () => {
  expect(captureConstraints('environment')).toEqual({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 15 } },
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
  })
})
test('captureErrorMessage traduce los errores conocidos', () => {
  const e = (name: string) => Object.assign(new Error('x'), { name })
  expect(captureErrorMessage(e('NotAllowedError'))).toBe(T.NotAllowedError)
  expect(captureErrorMessage(e('NotFoundError'))).toBe(T.NotFoundError)
  expect(captureErrorMessage(e('NotReadableError'))).toBe(T.NotReadableError)
  expect(captureErrorMessage(e('OverconstrainedError'))).toBe('No puedo abrir la cámara: OverconstrainedError')
  expect(captureErrorMessage('boom')).toBe('No puedo abrir la cámara: desconocido')
})

// tests/diag.test.ts
const pair = (l: string, r: string) => [
  { type: 'transport', selectedCandidatePairId: 'P' },
  { type: 'candidate-pair', id: 'P', localCandidateId: 'L', remoteCandidateId: 'R' },
  { type: 'local-candidate', id: 'L', candidateType: l },
  { type: 'remote-candidate', id: 'R', candidateType: r },
]
test('ruta host/prflx es solo LAN', () => {
  expect(summarizeStats(pair('host', 'prflx'))).toEqual({ local: 'host', remote: 'prflx', lanOnly: true })
})
test('srflx o relay no es solo LAN', () => {
  expect(summarizeStats(pair('srflx', 'host'))!.lanOnly).toBe(false)
  expect(summarizeStats(pair('host', 'relay'))!.lanOnly).toBe(false)
})
test('sin par elegido devuelve null', () => { expect(summarizeStats([])).toBeNull() })
```

  En Safari no siempre existe el informe `transport`: si falta, `summarizeStats` usa el `candidate-pair` con `nominated: true` y `state: 'succeeded'`. Añadir esa cuarta prueba.

- [ ] **Step 2: Ejecutar y ver que fallan.** Run: `npm test`. Expected: FAIL en `capture` y `diag`.

- [ ] **Step 3: Implementar** `texts.ts`, `capture.ts` y `diag.ts`. Run: `npm test`. Expected: PASS.

- [ ] **Step 4: Escribir la prueba de humo que falla** en `e2e/smoke.spec.ts`. `playwright.config.ts`: `webServer` = `npm run build && npm run preview` en `http://localhost:4173`, Chromium con `launchOptions.args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']`, `timeout: 90_000`.

  - `sin código muestra la ayuda de escanear`: abrir `/` → se ve el texto `T['inicio ayuda']` y el botón `T['botón crear']`; no existen los botones "Cámara" ni "Ver".
  - `el fragmento se guarda y se borra de la barra`: abrir `/#casa=abcdefghjkmnpqrstuvw` → `page.url()` ya no contiene `casa=`, y tras recargar siguen visibles "Cámara" y "Ver".
  - `un espectador ve a la cámara`: dos contextos con el mismo código. En A pulsar "Cámara"; en B pulsar "Ver" y luego "Toca para ver". Esperar hasta 60 s a que en B `document.querySelector('video').videoWidth > 0`, y a que la línea de diagnóstico de B contenga `solo red local`. Si a los 60 s no hay conexión, el mensaje del fallo debe incluir el último estado que muestra B, para distinguir "relés inaccesibles desde esta máquina" de un fallo de la app.

- [ ] **Step 5: Ejecutar y ver que falla.** Run: `npm run test:e2e`. Expected: FAIL (pantallas sin implementar). Si falta el navegador, `npx playwright install chromium`.

- [ ] **Step 6: Implementar las pantallas.**
  - `main.ts`: `resolveCode(location.hash, localStorage)`, luego `history.replaceState(null, '', location.pathname)`; monta inicio; `go()` desmonta la pantalla actual y monta la siguiente.
  - Inicio: sin código, los textos de "inicio sin código" y "inicio ayuda" y el botón "Crear casa aquí" (`generateCode` + `saveCode`). Con código, botones "Cámara", "Ver", "Añadir dispositivo (QR)" (dibuja `shareUrl(location.href, code)` como QR en un `<canvas>` con `qrcode-generator`, corrección de errores `M`) y "Olvidar esta casa" (pide confirmación).
  - Cámara: `startCapture('environment')`, vista previa en `<video muted playsinline autoplay>`, `joinHouse(code, 'camera')`, y en cada `onPeer(id, 'viewer')` → `sendStream(stream, id)`. Muestra "Grabando · {n} viendo". Un error de captura muestra `captureErrorMessage`. Al desmontar: parar pistas y `leave()`.
  - Ver: botón "Toca para ver"; al pulsarlo, `joinHouse(code, 'viewer')` y "Buscando la cámara…"; en `onStream`, asignar a `<video playsinline autoplay>` y mostrar "En directo". Línea de diagnóstico cada 3 s con `describeRoute`: `Ruta: {local} → {remote} · solo red local`, o `· ¡NO es solo red local!` en rojo si `lanOnly` es falso. Los errores del enlace muestran su texto de la tabla.
  - `style.css`: fondo negro, texto claro, botones de al menos 56 px de alto, respeta `env(safe-area-inset-*)`.

- [ ] **Step 7: Ejecutar todo.** Run: `npm test && npm run test:e2e`. Expected: PASS. Si la tercera prueba de humo falla por relés inaccesibles, anotarlo en el informe de la tarea con el estado mostrado; no se relaja la prueba.

- [ ] **Step 8: Commit.** `git add -A && git commit -m "Add setup, camera and viewer screens with smoke test"`

---

### Task 4: Publicar y probar con dos iPhones

**Files:**
- Create: `.github/workflows/pages.yml`, `README.md`

- [ ] **Step 1: Escribir el flujo de despliegue.** En `push` a `main`: `actions/checkout`, `actions/setup-node` con Node 24 y caché npm, `npm ci`, `npm test`, `npm run build`, `actions/configure-pages`, `actions/upload-pages-artifact` con `dist`, `actions/deploy-pages`. Permisos `pages: write`, `id-token: write`, `contents: read`. La prueba de humo no corre en CI (depende de relés públicos).

- [ ] **Step 2: Escribir `README.md`** en español: qué es, cómo se usa (crear casa en el móvil cámara, escanear el QR con los demás), requisitos (misma wifi, no red de invitados, iPhone cámara enchufado y con la web en primer plano, espectadores en Safari y no como app de pantalla de inicio), qué viaja por internet (solo el saludo cifrado) y qué no, y el aviso de que no es un dispositivo de seguridad certificado. Incluye la sección "Prueba con dos iPhones" del paso 4.

- [ ] **Step 3: PARAR y pedir confirmación a Manu antes de publicar.** Publicar crea un repositorio público `manupm87/baby-monitor` y una web pública en `https://manupm87.github.io/baby-monitor/`. Solo con su sí: `gh repo create manupm87/baby-monitor --public --source . --push`, activar Pages con origen GitHub Actions (`gh api -X POST repos/manupm87/baby-monitor/pages -f build_type=workflow`), y esperar a que el flujo termine en verde (`gh run watch`).

- [ ] **Step 4: Prueba con dos iPhones (la hace Manu).** Checklist a entregarle:
  1. iPhone A, en Safari: abrir la web → "Crear casa aquí" → "Cámara" → permitir cámara y micro.
  2. En A: "Añadir dispositivo (QR)". Con la cámara del iPhone B, escanear y abrir en Safari.
  3. En B: "Ver" → "Toca para ver". ¿Aparece el vídeo? ¿Cuánto tarda? ¿Se oye?
  4. ¿Qué dice la línea "Ruta" en B?
  5. Bloquear B: ¿sigue sonando el audio?
  6. Con datos móviles desactivados y solo wifi en ambos: ¿sigue igual?

- [ ] **Step 5: Decidir según el resultado.** Si B conecta: seguir con la Tarea 5. Si B no conecta (riesgo 3 de la spec): aplicar el plan B antes de seguir. En `viewer/screen.ts`, tras "Toca para ver", pedir `getUserMedia({audio: true})`, parar las pistas al instante y no enviarlas nunca; explicar en pantalla que el permiso solo sirve para encontrarse en la wifi. Volver a publicar y repetir el paso 4.

- [ ] **Step 6: Commit** de lo que haya cambiado.

---

### Task 5: Cámara que aguanta toda la noche

**Files:**
- Create: `src/camera/watchdog.ts`, `src/camera/wakelock.ts`
- Modify: `src/camera/screen.ts`, `src/style.css`
- Test: `tests/watchdog.test.ts`, `tests/wakelock.test.ts`

**Interfaces:**
- Consumes: `Link.sendBeat`, `Link.replaceTrack`, `Link.onPeer`, `startCapture`.
- Produces:
  ```ts
  // src/camera/watchdog.ts
  export const STALL_MS = 5000
  export class CaptureWatchdog {
    constructor(now: () => number)
    frame(mediaTime: number): void     // se llama cada segundo con video.currentTime de la vista previa
    trackEnded(): void
    restarted(): void                  // tras un getUserMedia nuevo
    get ok(): boolean
  }
  // src/camera/wakelock.ts
  export type WakeDeps = { request: (() => Promise<{ release(): Promise<void> }>) | null; isVisible: () => boolean }
  export class WakeKeeper {
    constructor(deps: WakeDeps)
    get supported(): boolean
    acquire(): Promise<boolean>        // false si no hay soporte o falla
    onVisibilityChange(): Promise<void>  // vuelve a pedirlo al volver a primer plano
    release(): Promise<void>
  }
  // src/camera/screen.ts
  export const BEAT_INTERVAL_MS = 2000
  export const DIM_AFTER_MS = 10000
  ```

- [ ] **Step 1: Escribir las pruebas que fallan.**

```ts
// tests/watchdog.test.ts
let t = 0; const now = () => t
beforeEach(() => { t = 0 })
test('ok mientras el tiempo de vídeo avanza', () => {
  const w = new CaptureWatchdog(now)
  w.frame(0.0); t = 1000; w.frame(0.9); t = 6000; w.frame(5.8)
  expect(w.ok).toBe(true)
})
test('parada si el tiempo de vídeo no avanza en 5 s', () => {
  const w = new CaptureWatchdog(now)
  w.frame(3.0); t = 4999; w.frame(3.0); expect(w.ok).toBe(true)
  t = 5000; w.frame(3.0); expect(w.ok).toBe(false)
})
test('se recupera cuando vuelve a avanzar', () => {
  const w = new CaptureWatchdog(now)
  w.frame(3.0); t = 6000; w.frame(3.0); expect(w.ok).toBe(false)
  t = 7000; w.frame(3.5); expect(w.ok).toBe(true)
})
test('una pista terminada es parada hasta restarted()', () => {
  const w = new CaptureWatchdog(now)
  w.frame(1); w.trackEnded(); expect(w.ok).toBe(false)
  t = 100; w.frame(2); expect(w.ok).toBe(false)
  w.restarted(); t = 200; w.frame(0.1); expect(w.ok).toBe(true)
})
test('recién creado, sin fotogramas, aún es ok durante 5 s', () => {
  const w = new CaptureWatchdog(now)
  t = 4999; expect(w.ok).toBe(true); t = 5000; expect(w.ok).toBe(false)
})
```

  `tests/wakelock.test.ts`: `sin soporte: supported es false y acquire devuelve false` (`request: null`); `acquire pide el bloqueo una vez`; `al volver a primer plano lo pide de nuevo` (dos llamadas a `request` tras `acquire()` + `onVisibilityChange()` con `isVisible` verdadero); `en segundo plano no lo pide`; `si request rechaza, acquire devuelve false y no lanza`.

- [ ] **Step 2: Ejecutar y ver que fallan.** Run: `npm test`. Expected: FAIL.

- [ ] **Step 3: Implementar `CaptureWatchdog` y `WakeKeeper`.** Run: `npm test`. Expected: PASS.

- [ ] **Step 4: Integrar en `camera/screen.ts`.**
  - `WakeKeeper` con `navigator.wakeLock?.request('screen')`; escucha `visibilitychange`. Si `supported` es falso o `acquire()` devuelve falso, muestra el texto "sin wake lock".
  - Cada segundo: `watchdog.frame(preview.currentTime)`. Las pistas llaman a `trackEnded()` en su evento `ended`.
  - Si `watchdog.ok` es falso: como mucho cada 5 s, `startCapture` de nuevo; si funciona, `link.replaceTrack` por cada pista, vista previa al nuevo stream, `watchdog.restarted()`.
  - Cada `BEAT_INTERVAL_MS`: `link.sendBeat({ captureOk: watchdog.ok, viewers })`.
  - `viewers` cuenta los pares con rol `viewer` presentes. Un par con rol `camera` muestra "Ya hay otra cámara en esta casa" mientras siga presente.
  - Atenuado: a los `DIM_AFTER_MS` sin tocar, una capa negra a pantalla completa con el estado en gris muy tenue (opacidad 0.15), que cambia de posición cada minuto para no marcar la pantalla. Un toque la quita durante otros 10 s. La vista previa sigue reproduciéndose debajo (hace falta para el `currentTime`).
  - Botón "Cambiar cámara" (alterna `environment`/`user` con `replaceTrack`).

- [ ] **Step 5: Ejecutar todo.** Run: `npm test && npm run test:e2e`. Expected: PASS.

- [ ] **Step 6: Commit.** `git add -A && git commit -m "Keep camera alive: wake lock, capture watchdog, beats, dimmed screen"`

---

### Task 6: Aviso de desconexión

**Files:**
- Create: `src/viewer/monitor.ts`, `src/viewer/alarm.ts`
- Modify: `src/viewer/screen.ts`, `src/style.css`
- Test: `tests/monitor.test.ts`

**Interfaces:**
- Consumes: `Link.onPeer`, `onPeerGone`, `onStream`, `onBeat`; `Beat`.
- Produces:
  ```ts
  // src/viewer/monitor.ts
  export const BEAT_TIMEOUT_MS = 8000
  export const SEARCH_TIMEOUT_MS = 30000
  export type SignalState = 'buscando' | 'en-directo' | 'sin-senal'
  export type LostReason = 'sin-latido' | 'camara-parada' | 'camara-salio'
  export class SignalMonitor {
    constructor(now: () => number)
    cameraJoined(peerId: string): void
    peerLeft(peerId: string): void
    streamArrived(peerId: string): boolean      // false si no viene de la cámara elegida
    beat(peerId: string, beat: { captureOk: boolean }): void
    tick(): void                                 // cada segundo
    get state(): SignalState
    get reason(): LostReason | null              // solo en 'sin-senal'
    get cameraId(): string | null
    get searchingTooLong(): boolean              // 'buscando' durante 30 s o más
    onChange(h: (state: SignalState, reason: LostReason | null) => void): void
  }
  // src/viewer/alarm.ts
  export function createAlarm(ctx: AudioContext): { start(): void; stop(): void; readonly sounding: boolean }
  ```

  Reglas: empieza en `buscando`. Pasa a `en-directo` cuando hay cámara elegida, ha llegado su stream y su último latido tiene `captureOk: true` y menos de 8 s. Desde `en-directo` pasa a `sin-senal` por latido ausente 8 s (`sin-latido`), latido con `captureOk: false` (`camara-parada`) o salida de la cámara (`camara-salio`). Desde `sin-senal` vuelve a `en-directo` cuando se cumple de nuevo la condición; tras `camara-salio` hace falta cámara nueva y stream nuevo. `buscando` nunca pasa a `sin-senal`. La cámara elegida es la primera que saluda; las demás se ignoran mientras la elegida siga presente.

- [ ] **Step 1: Escribir las pruebas que fallan** en `tests/monitor.test.ts`, con reloj inyectado `t`. Ayudante `live(m)`: `m.cameraJoined('cam'); m.streamArrived('cam'); m.beat('cam', {captureOk: true}); m.tick()`.

  - `empieza buscando`: `state === 'buscando'`, `reason === null`.
  - `en directo con cámara, stream y latido`: tras `live(m)`, `state === 'en-directo'`.
  - `sin stream no hay directo`: cámara y latido sin `streamArrived` → `'buscando'`.
  - `sin latidos durante 8 s`: `live(m)`; `t = 7999; m.tick()` → `'en-directo'`; `t = 8000; m.tick()` → `'sin-senal'` con `reason === 'sin-latido'`.
  - `la cámara avisa de que no graba`: `live(m)`; `m.beat('cam', {captureOk: false}); m.tick()` → `'sin-senal'`, `'camara-parada'`.
  - `la cámara se va`: `live(m)`; `m.peerLeft('cam')` → `'sin-senal'`, `'camara-salio'`, `cameraId === null`.
  - `se recupera al volver los latidos`: tras `sin-latido`, `t = 20000; m.beat('cam', {captureOk: true}); m.tick()` → `'en-directo'`, `reason === null`.
  - `tras irse la cámara hace falta stream nuevo`: `live(m)`; `peerLeft('cam')`; `cameraJoined('cam2')`; `beat('cam2', ok)`; `tick()` → sigue `'sin-senal'`; `streamArrived('cam2')`; `tick()` → `'en-directo'`.
  - `ignora una segunda cámara`: `live(m)`; `cameraJoined('otra')`; `streamArrived('otra')` devuelve `false`; `beat('otra', {captureOk: false})`; `tick()` → `'en-directo'` y `cameraId === 'cam'`.
  - `que se vaya un espectador no afecta`: `live(m)`; `peerLeft('visor')` → `'en-directo'`.
  - `búsqueda larga`: sin cámara, `t = 29999; tick()` → `searchingTooLong === false`; `t = 30000; tick()` → `true`, y `state` sigue `'buscando'`.
  - `onChange solo avisa en los cambios`: tres `tick()` seguidos en `en-directo` → el manejador se llamó una vez.

- [ ] **Step 2: Ejecutar y ver que fallan.** Run: `npm test -- monitor`. Expected: FAIL.

- [ ] **Step 3: Implementar `SignalMonitor`.** Run: `npm test`. Expected: PASS.

- [ ] **Step 4: Implementar `createAlarm`.** Oscilador de 880 Hz, pitidos de 300 ms con 300 ms de silencio, en bucle hasta `stop()`, programados con el reloj del `AudioContext` y no con temporizadores (Safari los frena con la pantalla bloqueada). Ganancia fija 0.6.

- [ ] **Step 5: Integrar en `viewer/screen.ts`.** "Toca para ver" crea y reanuda el `AudioContext` (el toque lo desbloquea). Los eventos del enlace alimentan el monitor; `tick()` cada segundo. `streamArrived` falso → se ignora ese stream. Al pasar a `sin-senal`: fondo rojo, "SIN SEÑAL", el texto del motivo, `alarm.start()` y botón "Silenciar alarma" (para el sonido, mantiene el aviso). Al volver a `en-directo`: `alarm.stop()` y pantalla normal. Con `searchingTooLong`: texto "búsqueda larga", sin alarma. Al volver la página a primer plano (`visibilitychange`): `tick()` inmediato y `play()` sobre el vídeo.

- [ ] **Step 6: Ampliar la prueba de humo.** Nuevo caso `cerrar la cámara dispara el aviso`: tras estar en directo, cerrar la página A → en B aparece "SIN SEÑAL" en menos de 15 s.

- [ ] **Step 7: Ejecutar todo.** Run: `npm test && npm run test:e2e`. Expected: PASS.

- [ ] **Step 8: Commit.** `git add -A && git commit -m "Add signal monitor and disconnection alarm"`

---

### Task 7: Escuchar con el móvil bloqueado, nivel de ruido y brillo

**Files:**
- Create: `src/viewer/meter.ts`
- Modify: `src/viewer/screen.ts`, `src/style.css`, `README.md`
- Test: `tests/meter.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function rmsLevel(samples: Float32Array): number   // 0..1: clamp((20·log10(rms) + 60) / 60)
  export function attachMeter(ctx: AudioContext, stream: MediaStream, onLevel: (level: number) => void): () => void
  export const BRIGHTNESS_MIN = 100, BRIGHTNESS_MAX = 300   // porcentaje
  ```

- [ ] **Step 1: Escribir las pruebas que fallan** en `tests/meter.test.ts`.

```ts
const sine = (amp: number) => Float32Array.from({ length: 2048 }, (_, i) => amp * Math.sin((2 * Math.PI * i) / 64))
test('silencio es 0', () => { expect(rmsLevel(new Float32Array(2048))).toBe(0) })
test('seno a escala completa ≈ 0.95', () => { expect(rmsLevel(sine(1))).toBeCloseTo(0.95, 2) })
test('seno a -40 dB de pico ≈ 0.28', () => { expect(rmsLevel(sine(0.01))).toBeCloseTo(0.283, 2) })
test('por debajo de -60 dB es 0', () => { expect(rmsLevel(sine(0.0005))).toBe(0) })
test('un array vacío es 0', () => { expect(rmsLevel(new Float32Array(0))).toBe(0) })
```

- [ ] **Step 2: Ejecutar y ver que fallan.** Run: `npm test -- meter`. Expected: FAIL.

- [ ] **Step 3: Implementar `rmsLevel` y `attachMeter`** (`AnalyserNode` con `fftSize` 2048 alimentado por `createMediaStreamSource`, sin conectar a la salida; muestrea 10 veces por segundo). Run: `npm test`. Expected: PASS.

- [ ] **Step 4: Integrar en `viewer/screen.ts`.**
  - El sonido sale por un `<audio autoplay playsinline>` propio con el mismo stream; el `<video>` va `muted`. Así el audio sigue con el móvil bloqueado.
  - `navigator.mediaSession.metadata` con título "Monitor de bebé"; los manejadores `play`/`pause` de Media Session vuelven a llamar a `audio.play()` (no se permite pausar desde la pantalla de bloqueo por accidente).
  - Barra de nivel de ruido alimentada por `attachMeter`, y un pico máximo de los últimos 10 s.
  - Deslizador de brillo de 100 a 300 que aplica `filter: brightness(N%)` al vídeo. Se recuerda en `localStorage` (`bm.brillo`).
  - Wake Lock también en el espectador mientras la pantalla esté visible (reutiliza `WakeKeeper`).

- [ ] **Step 5: Actualizar el README** con la segunda ronda de prueba en iPhone:
  1. Con B bloqueado, ¿sigue el audio pasados 10 minutos?
  2. Bloquear A (la cámara): ¿salta la alarma en B? ¿Y con B también bloqueado?
  3. Bajar el Centro de Control en A y volver: ¿se recupera solo?
  4. Recibir una llamada en B y colgar: ¿vuelve el audio?
  5. Dejarlo 30 minutos: ¿se calienta A? ¿Cuánta batería gasta enchufado?

- [ ] **Step 6: Ejecutar todo y publicar.** Run: `npm test && npm run test:e2e`. Expected: PASS. `git add -A && git commit -m "Add background audio, noise meter and brightness"` y `git push` (el repositorio ya es público desde la Tarea 4).

- [ ] **Step 7: Entregar a Manu** la segunda ronda de prueba y recoger los resultados. Lo que falle vuelve como tarea nueva.
