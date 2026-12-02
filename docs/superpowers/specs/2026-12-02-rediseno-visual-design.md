# Rediseño visual: dirección "Lamparilla"

Fecha: 2026-12-02. Manu vio un prototipo con tres direcciones y eligió la A.
Referencia visual: `docs/superpowers/specs/2026-12-02-rediseno-prototipo.html`
(ábrelo en un navegador; solo vale la dirección A, las otras dos se descartaron).

## Para qué

La app funciona pero parece una página de pruebas: botones de sistema apilados,
texto de diagnóstico a la vista, ningún movimiento. Manu quiere que sea agradable,
que apetezca usarla y que parezca una aplicación profesional, con animaciones
fluidas entre estados.

Se usa de noche, medio dormido y a oscuras. Eso manda sobre todo lo demás.

## Objetivos

- Las tres pantallas (inicio, ver, cámara) con una identidad visual propia y coherente.
- El estado importante se entiende de un vistazo y va sobre el vídeo.
- El diagnóstico técnico sigue disponible, pero detrás de un toque.
- Movimiento con sentido en cada cambio de estado.
- El ruido se ve de reojo, sin leer nada.

## Fuera

- Cambios en la conexión, el filtro de red local, la alarma, los latidos, el
  vigilante de la captura o el protocolo. Solo cambia la capa visual.
- Funciones nuevas: detección de llanto, tema claro, instalación como app,
  otros idiomas.

## Lo que sería un fracaso

- Una animación que retrase o esconda un aviso. La pantalla roja y la alarma
  salen al momento; el texto se lee desde el primer fotograma.
- Recortar al bebé: el vídeo nunca se recorta para llenar un hueco.
- Calentar o gastar el móvil cámara: una vez atenuada su pantalla no se anima nada.
- Romper el toque que desbloquea el sonido en iOS (`audio.play()` dentro del `click`).
- Perder una comprobación de las pruebas actuales para que pase el diseño nuevo.

## Enfoques considerados

1. **A · Lamparilla (elegida).** Noche cálida con una luz ámbar; el vídeo en una
   tarjeta con un halo que crece con el sonido. Es la que menos deslumbra.
2. **B · Instrumento.** Vídeo a pantalla completa con controles flotantes y letra
   monoespaciada. Más técnica; los controles tapan parte de la imagen.
3. **C · Luna.** Cielo azul con una luna como personaje. Más infantil.

Cómo se construye (decisión de Claude): CSS propio con variables, sin framework ni
librería de animación. Al cambiar de pantalla, la nueva se monta al momento, dentro
del mismo toque, y entra con una animación de CSS; no se usa la View Transitions API
porque aplaza el montaje y en iOS el toque que da permiso al sonido no puede
esperar. Los muelles se hacen con curvas de CSS. Motivo: cero dependencias nuevas
en ejecución y nada que cargar de fuera. Las fuentes van empaquetadas (paquetes
`@fontsource-variable/*`), no desde un CDN.

## Identidad

Tema oscuro único, a propósito (`color-scheme: dark`).

| Token | Valor | Uso |
|---|---|---|
| `--bg` | `#16131d` | fondo |
| `--surface` | `#221d2b` | tarjetas, bandeja, hojas |
| `--surface-2` | `#2f2839` | botones dentro de una tarjeta |
| `--fg` | `#f6eee2` | texto |
| `--muted` | `#a9a0b3` | texto secundario |
| `--accent` | `#f4b56a` | acción principal, halo, barras de sonido |
| `--accent-fg` | `#2b1a04` | texto sobre el acento |
| `--ok` | `#9ad7ae` | en directo, solo red local |
| `--warn` | `#ffcc66` | avisos |
| `--alert` | `#d93a40` | sin señal, errores, grabando parado |

- Tipos: **Fraunces** (variable, peso 600) para títulos y rótulos de tarjeta;
  **Figtree** (variable) para todo lo demás. Cifras con `tabular-nums`.
- Radios: 28 px en tarjetas y vídeo, 18 px en botones de bandeja, píldora en
  estados e interruptores.
- Iconos: SVG de trazo en línea (1,8 px, extremos redondos), en un módulo propio.
  Sin emojis.
- Marca: una media luna ámbar con resplandor (la del prototipo). También como
  favicon SVG, icono de 180 px para iOS y `theme-color` `#16131d`.
- Sobre el vídeo no se usa desenfoque de fondo (`backdrop-filter`): las píldoras
  llevan fondo negro al 55 %. El desenfoque sobre vídeo en directo gasta batería
  toda la noche.

## Pantallas

Columna centrada de 480 px como máximo en la pantalla de inicio. En "Ver" y
"Cámara", con pantalla ancha (≥ 820 px) o móvil apaisado, dos columnas: vídeo a la
izquierda y bandeja a la derecha.

La tarjeta del vídeo toma la proporción del vídeo que llega (se actualiza cuando
cambia) y se limita al alto disponible. Nunca `object-fit: cover`.

### Inicio

- Marca, "Monitor de bebé" y el lema "El vídeo y el sonido no salen de tu wifi."
- Dos tarjetas grandes, siempre en este orden: **Ver** ("Mira y escucha desde este
  móvil") y **Cámara** ("Este móvil se queda con el bebé"). Lleva el color de acento
  "Ver" si el dispositivo está vinculado y "Cámara" si no lo está.
- Sin vincular, pulsar "Ver" enseña el aviso actual como tarjeta de aviso, bajo las
  tarjetas.
- Vinculado, al pie: "Añadir otro móvil" (abre la hoja del QR) y "Desvincular".
- "Desvincular" abre una hoja de confirmación propia en vez del `confirm()` del
  navegador: "¿Desvincular este dispositivo?", "Tendrás que volver a escanear el
  QR.", botones "Desvincular" (rojo) y "Cancelar".

### Ver

- **Antes del toque:** en el hueco del vídeo, un botón redondo grande "Toca para
  ver" con resplandor suave, y debajo "Hace falta un toque para que suene."
- **Buscando:** en el hueco del vídeo, anillos que respiran; la píldora de estado
  dice "Buscando la cámara…". Los avisos de búsqueda larga, cámara que no graba y
  error de enlace salen como tarjetas de aviso bajo el vídeo.
- **En directo:** sobre el vídeo, botón redondo de volver, píldora de estado (punto
  verde que late + el texto de estado actual) y píldora de red.
- **Píldora de red:** "Solo red local" (verde), "Fuera de la red local" (roja) o
  "Red sin comprobar" (gris). Un toque enseña u oculta la línea "Ruta: …" de hoy.
  Si está en rojo, la línea se enseña sola.
- **Bandeja:** sonido, interruptor "Modo noche" con su línea de estado y su aviso,
  y brillo (icono de sol + deslizador).
- **Sonido:** una fila de barras con el historial reciente (unos 12 s; cada barra
  es el máximo de su medio segundo). Sustituye a la barra con raya de pico: el
  historial enseña lo mismo y mejor. Sigue siendo un `role="meter"`. Sin cifras.
- **Halo:** alrededor de la tarjeta del vídeo, un resplandor ámbar cuya intensidad
  sigue el nivel de sonido actual. Hecho con un pseudo-elemento ya difuminado al
  que solo se le cambia la opacidad.
- **Toque necesario a mitad de sesión** (el navegador bloqueó el sonido): el mismo
  botón redondo, encima del vídeo.
- **Sin señal:** una capa roja se abre desde el centro y ocupa la pantalla: icono
  con ondas, "Sin señal", el motivo y "Silenciar alarma". Al silenciar, la capa se
  recoge en una franja roja sobre el vídeo (título + motivo + "Alarma silenciada")
  que sigue ahí hasta que vuelva la señal, para poder ver la imagen si la hay.
  Un motivo nuevo vuelve a abrir la capa, igual que hoy vuelve a sonar.

### Cámara

- Sobre la vista previa: volver, píldora "Grabando" (punto rojo que late) y píldora
  "N viendo" (icono de ojo). Si la captura no va, la primera píldora dice "Parada"
  en rojo y el motivo sale como tarjeta de aviso.
- Avisos (otra cámara con el mismo QR, error de enlace, pantalla que no se puede
  mantener encendida) como tarjetas de aviso bajo la vista previa.
- Bandeja con tres acciones de icono y rótulo corto: "Girar", "Noche", "Añadir".
  Cada una conserva su nombre accesible completo ("Cambiar cámara", "Modo noche",
  "Añadir otro móvil"). "Noche" se ve encendida cuando el modo noche está aplicado.
  Debajo, la línea de estado del modo noche y su aviso.
- Una línea: "La pantalla se oscurece sola a los 10 s y sigue grabando."
- "Detalles técnicos" (plegado): las líneas "Controles de cámara: …" y
  "Captura: …". La línea "Captura:" sigue saliendo también en el texto tenue de
  la pantalla atenuada, como hoy.
- **Hoja del QR:** sube desde abajo con el título "Añade otro móvil", el QR sobre
  una tarjeta blanca grande, "Escanéalo con la cámara del otro móvil." y "Cerrar".
  Se cierra con el botón, tocando fuera o sola a los 60 s, como hoy. La primera
  vez se abre sola, como hoy.
- **Atenuado:** igual que hoy (negro, texto casi invisible que cambia de sitio),
  pero entra con un fundido de un segundo. Con la pantalla atenuada no hay
  ninguna animación en marcha.

## Movimiento

| Dónde | Qué |
|---|---|
| Cambio de pantalla | La que entra sube y aparece (≈ 350 ms). La que sale se quita al momento. |
| Inicio | Marca, tarjetas y pie entran escalonados. |
| Cualquier botón | Se hunde al pulsarlo (escala 0,97). |
| Punto de estado | Late. |
| Sonido | Barras e intensidad del halo siguen el nivel. |
| Modo noche | El botón del interruptor gira con muelle; la imagen cambia con fundido. |
| Hojas (QR, confirmar) | Suben con muelle; el fondo se oscurece. |
| Sin señal | La capa roja se abre desde el centro en ≤ 400 ms; ondas alrededor del icono. |
| Buscando / antes del toque | Anillos que respiran; resplandor del botón. |
| Atenuado de la cámara | Fundido a negro. |

Con `prefers-reduced-motion`, todo cambia sin animación.

## Restricciones

- Los textos que hoy indican un estado se conservan (pueden cambiar de sitio y de
  estilo): "En directo", "Buscando la cámara…", los motivos de la alarma, "Modo
  noche: activado/desactivado", "Ruta: …", "Captura: …". Los textos nuevos y los
  que cambian están en este documento.
- Cada pantalla sigue siendo `mount(root, deps)` que devuelve `unmount()`. Textos
  en `src/texts.ts`. TypeScript estricto. Sin framework.
- La lógica que decide (monitor de señal, alarma, estado en directo, vigilante,
  modo noche) no se toca; solo cambia lo que se pinta con sus resultados.
- Compatible con Safari de iOS 16.4 en adelante: lo que un Safari antiguo no tenga
  (curvas `linear()`, `@starting-style`) cae a una curva normal o se queda sin
  animación, sin romper nada.
- Las pruebas unitarias y de extremo a extremo actuales siguen comprobando lo
  mismo; se adaptan sus selectores, no se quitan casos.

## Lo que queda al que lo construye

Medidas exactas, curvas, tiempos dentro de lo dicho, nombres de clases y el
reparto en módulos, tomando el prototipo como guía de aspecto.
