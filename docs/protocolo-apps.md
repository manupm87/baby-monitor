# Protocolo entre apps, versión 1

Este documento describe cómo se hablan las apps nativas del monitor de bebé (iPhone y Android) dentro
de la wifi de casa, sin ningún servidor. Está pensado para que alguien pueda escribir una app
compatible, por ejemplo la de Android, sin ver el código de la otra. Todo lo necesario está aquí y
en los vectores de prueba (`docs/protocolo-apps-vectores.json`).

La implementación de referencia, en TypeScript, está en `scripts/protocolo/reference.ts`. Si este
documento y la referencia no dicen lo mismo, es un error: avísalo.

## 1. Qué hace el protocolo, en pocas palabras

Hay dos papeles:

- **Cámara**: el móvil que se queda junto al bebé. Envía vídeo y sonido.
- **Espectador**: el móvil de los padres. Recibe vídeo y sonido. Puede haber hasta 3 a la vez.

Los dos comparten un secreto, el **código de emparejamiento**, que pasa de la cámara al espectador
con un QR. Con él:

1. La cámara se anuncia en la wifi (DNS-SD, también llamado Bonjour o mDNS) y espera conexiones
   TCP.
2. El espectador la encuentra y abre una conexión TCP con ella.
3. Por esa conexión hacen un **saludo**: cada uno manda un número al azar, los dos sacan del
   código unas claves de sesión, y a partir de ahí todo va cifrado y autenticado. Quien no tiene
   el código no puede leer nada ni escribir nada que el otro acepte.
4. Ya cifrados, se presentan (mensaje `hola`), y la cámara manda una oferta de WebRTC que el
   espectador responde.
5. Con WebRTC conectado, la conexión TCP se cierra. El vídeo y el sonido van por WebRTC, y el
   estado de la cámara por un canal de datos de WebRTC llamado `control`.

Nada sale de la wifi: no hay servidores de ningún tipo (tampoco STUN ni TURN), y solo se aceptan
direcciones de la red local (sección 9).

## 2. Palabras que se usan

- **Quien llama**: el lado que abre la conexión TCP. Normalmente un espectador (o una cámara que
  comprueba si ya hay otra, sección 10). En el código de la referencia, *client*.
- **Quien escucha**: el lado que acepta la conexión TCP. Siempre una cámara. En el código, *server*.
- **Marco**: un trozo de la conexión TCP con su longitud delante (sección 5).
- **Carga**: lo que va dentro de un marco, sin la longitud.
- **Hex**: bytes escritos en hexadecimal, dos cifras minúsculas por byte (`0a` = 10).
- **HKDF-SHA256**: función estándar (RFC 5869) que saca claves de un secreto. Tiene tres
  entradas: el material (el secreto), la sal y la información (una etiqueta). Si la plataforma no
  la trae, se escribe en pocas líneas sobre HMAC-SHA256: `PRK = HMAC(clave = sal, datos =
  material)` y, como aquí se piden 32 bytes, `resultado = HMAC(clave = PRK, datos = info || 0x01)`.
- **AES-256-GCM**: cifrado autenticado estándar. Con una clave de 32 bytes, un nonce de 12 bytes y
  unos datos asociados, cifra y añade una etiqueta de 16 bytes; al descifrar, si algo no cuadra
  (otra clave, otro nonce, un byte cambiado), falla.

## 3. Valores del protocolo v1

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

"Orden de red" es el byte más significativo primero (big-endian). Las cadenas de sal e info son sus
bytes en UTF-8 (ASCII), sin terminador.

## 4. El código de emparejamiento y el enlace del QR

### El código

- 20 caracteres, cada uno de `abcdefghjkmnpqrstuvwxyz23456789` (31 símbolos: faltan `i`, `l`,
  `o`, `0` y `1` para no confundirlos). Solo minúsculas. Unos 99 bits de azar.
- Lo crea la cámara la primera vez, con el generador criptográfico del sistema y **sin sesgo**:
  se toma un byte al azar; si es 248 o más se descarta; si no, el carácter es
  `alfabeto[byte % 31]`. Así cada símbolo sale con la misma probabilidad.
- Cada dispositivo lo guarda en su almacén seguro (Llavero en iPhone, Keystore o equivalente en
  Android), solo en ese dispositivo, sin copia en la nube.
- Es la única cosa secreta. No se anuncia nada derivado de él en la wifi.

### El enlace

El QR contiene un enlace `https`:

```
<base>#casa=<código>&v=1&en=<IPv4>:<puerto>
```

- `<base>` es la dirección de la web de la app (por ejemplo `https://example.invalid/app` en los
  vectores). Lo importante va después de `#`, en el fragmento, que el navegador nunca envía a
  ningún servidor.
- `casa`: el código.
- `v`: la versión del protocolo (`1`).
- `en` (opcional): la **pista de dirección**, la dirección IPv4 local de la cámara y su puerto en
  el momento de enseñar el QR, por ejemplo `en=192.168.1.20:48612`.

Ejemplo: `https://example.invalid/app#casa=abcdefghjkmnpqrstuvw&v=1&en=192.168.1.20:48612`.

### Cómo se lee un enlace

El espectador acepta lo que el usuario escanee o pegue. Reglas, en este orden:

1. Se quita el espacio en blanco al principio y al final (cualquier carácter de espacio en blanco
   de Unicode: espacios, tabuladores, saltos de línea…).
2. Si lo que queda no tiene `#` y es un código válido, es el código solo: vale, sin pista.
3. Si hay `#`, el fragmento es lo que va tras el primer `#`. Si no hay `#`, el texto entero se toma
   como fragmento solo si no contiene ninguno de `?`, `/` ni `:` (así vale pegar solo
   `casa=…&v=1`); si contiene alguno, es una dirección sin fragmento y el enlace es **inválido**.
   Consecuencia: un fragmento pegado sin `#` que lleve la pista `en=…:…` también es inválido;
   con `#` delante vale.
4. El fragmento se parte por `&` en parámetros `nombre=valor` (por el primer `=`). Los valores no
   se decodifican (no hace falta: ni el código ni la pista llevan caracteres especiales). Si un
   nombre se repite, vale el primero. Los parámetros desconocidos se ignoran (por ejemplo el
   `modo=ver` del enlace de la web).
5. `v`: si falta, vale como `1`. Debe ser de 1 a 9 cifras decimales, sin ceros delante (de `1` a
   `999999999`); cualquier otra cosa hace el enlace **inválido**. Si es mayor que 1, el error es **versión más nueva**: se dice
   en pantalla "Actualiza la app en los dos dispositivos".
6. `casa` debe ser un código válido (20 caracteres del alfabeto, en minúsculas). Si falta o no es
   válido, **inválido**.
7. `en` nunca invalida el enlace: si no es exactamente `<IPv4>:<puerto>` con la IPv4 en decimal
   sin ceros delante, la IPv4 de red local (sección 9) y el puerto entre 1 y 65 535, el enlace
   vale pero **sin pista**.

El código en la consulta (`https://…/app?casa=…`, también `https://…/app?modo=ver&casa=…`) **no
vale**: solo se lee del fragmento, y por la regla 3 un texto con `?` y sin `#` es inválido.

Los casos están en los vectores `links` y `badLinks` (sección 12).

## 5. Marcos

Por la conexión TCP solo van marcos:

```
+---------------------------+----------------------+
| longitud (4 bytes, big-   | carga (longitud      |
| endian, sin signo)        | bytes)               |
+---------------------------+----------------------+
```

- La longitud cuenta solo la carga. Máximo 65 536. Si llega una longitud mayor, se cierra la
  conexión sin leer más.
- Un marco puede llegar partido en varias lecturas de TCP, o varios marcos juntos en una: hay que
  acumular hasta tener los 4 bytes de longitud y luego la carga entera.
- El primer marco de cada lado es su saludo en claro. Todos los demás llevan un mensaje cifrado.

## 6. El saludo

### Saludo en claro

En la versión 1, carga de 37 bytes exactos:

```
44 54 4C 42   01        <32 bytes al azar>
"DTLB"        versión   azar
```

Cada lado genera sus 32 bytes con el generador criptográfico del sistema, nuevos en cada conexión.

**Los 5 primeros bytes (`DTLB` y un byte de versión) no cambiarán en ninguna versión futura**: es
lo que permite a dos apps de versiones distintas saber que no se entienden. El resto de la carga
(y su longitud) puede cambiar con la versión.

### Claves

```
claveCasa = HKDF-SHA256(material = UTF-8(código), sal = "dtl-babymon/v1", info = "house-key", 32 bytes)
sal       = azarDeQuienLlama || azarDeQuienEscucha        (64 bytes, siempre en este orden)
c2s       = HKDF-SHA256(material = claveCasa, sal, info = "c2s", 32 bytes)
s2c       = HKDF-SHA256(material = claveCasa, sal, info = "s2c", 32 bytes)
```

- `c2s` cifra lo que va **de quien llama a quien escucha**; `s2c`, lo que va al revés. Cada lado
  cifra con la clave de su sentido y descifra con la del otro.
- Que haya una clave por sentido, y que la sal siempre ponga primero el azar de quien llama,
  importa: así un mensaje devuelto a quien lo mandó no se descifra, y uno grabado de otra conexión
  tampoco (los azares son otros).

### Mensajes cifrados

Para cada mensaje cifrado:

```
nonce  = 00 00 00 00 || contador (8 bytes, big-endian)
carga  = AES-256-GCM(clave del sentido, nonce, datos asociados = 44 54 4C 42 01, texto)
       = texto cifrado || etiqueta (16 bytes)
```

- Cada sentido tiene su contador. El primer mensaje cifrado de cada sentido usa el 0, el
  siguiente el 1, y así. El saludo en claro no cuenta.
- Quien recibe lleva la cuenta de lo que espera y descifra con ese número. No se manda el
  contador: si se pierde o se repite un mensaje, el descifrado falla y se cierra (TCP no pierde ni
  desordena, así que esto solo pasa si alguien manipula la conexión).
- Nunca se repite un contador con la misma clave. El último contador que se usa es 2^64 − 2
  (18 446 744 073 709 551 614): un lado que necesitaría el 2^64 − 1 cierra la conexión en lugar de
  mandar o descifrar (en la práctica no pasa). La referencia lanza un error con 2^64 − 1.
- El texto es un mensaje JSON en UTF-8 (sección 7). Una carga cifrada mide siempre lo que el
  texto más 16.

### Orden

```
Quien llama (espectador)                      Quien escucha (cámara)
  | -- marco: saludo en claro (azar C) -------------> |
  | <------------- marco: saludo en claro (azar S) -- |
  |   los dos calculan c2s y s2c                      |
  | -- marco: hola cifrado con c2s, contador 0 -----> |
  |                       descifra; si falla, cierra  |
  | <------- marco: hola cifrado con s2c, contador 0 -|
  | descifra; si falla, cierra                        |
  | <---------- marco: oferta (s2c, contador 1) ------|   (o "lleno", y cierra)
  | -- marco: respuesta (c2s, contador 1) ----------> |
  |   WebRTC conecta; se cierra la conexión TCP       |
```

1. Quien llama manda su saludo en claro.
2. Quien escucha comprueba el primer marco **en este orden** (antes de todo, el límite de 65 536
   bytes de la sección 5):
   1. la carga mide al menos 5 bytes y empieza por `DTLB`; si no, cierra sin responder ni enseñar
      nada: no es este protocolo;
   2. el byte de versión; si no es `01`, responde igualmente con su saludo en claro (para que el
      otro también sepa la versión), cierra y enseña "Actualiza la app en los dos dispositivos";
   3. solo con versión `01`: la carga mide exactamente 37 bytes; si no, cierra sin enseñar nada.

   Si todo cuadra, responde con su saludo en claro.
3. Quien llama comprueba el saludo de quien escucha con las mismas reglas y en el mismo orden. Si
   la versión es otra, cierra y enseña "Actualiza la app en los dos dispositivos".
4. Quien llama manda su `hola` cifrado.
5. Quien escucha lo descifra. **No manda nada cifrado hasta haber descifrado el `hola` del
   otro.** Si no se descifra, cierra (es un dispositivo de otra casa, o alguien sin el código).
6. Quien escucha responde con su `hola` cifrado; quien llama lo descifra o cierra.
7. Cada lado comprueba el `hola` del otro (sección 7). Si su `v` no es `1`, cierra y enseña
   "Actualiza la app en los dos dispositivos". Si está mal formado, cierra sin enseñar nada.
8. Sigue lo de la sección 8.

El **plazo del saludo** es de 5 s, contados por cada lado desde que la conexión TCP queda
abierta hasta que ha descifrado el `hola` del otro. Pasado, cierra.

## 7. Mensajes por la conexión TCP

Todos son objetos JSON en UTF-8 con un campo `t` que dice qué son. **El orden de los campos y los
espacios del JSON son libres**: quien recibe analiza el JSON, no compara bytes. Un mensaje con un
`t` desconocido se ignora (para que versiones futuras puedan añadir mensajes). Los campos
desconocidos dentro de un mensaje conocido también se ignoran. Un texto que no es JSON, o un
mensaje conocido al que le falta un campo obligatorio o lo trae con otro tipo, es un error: se
cierra.

### `hola` — presentación (los dos lados, primer mensaje cifrado)

```json
{"t":"hola","papel":"espectador","id":"0123456789abcdef","v":1,"so":"ios"}
{"t":"hola","papel":"camara","id":"fedcba9876543210","v":1,"so":"android","emitiendo":true}
```

| Campo | Tipo | Qué es |
|---|---|---|
| `papel` | `"camara"` o `"espectador"` | El papel de quien lo manda. Quien escucha siempre es `"camara"`. |
| `id` | 16 caracteres hex en minúsculas | Identificador al azar de esta ejecución de la app (se crea al abrirla). Solo sirve para la regla de las dos cámaras. |
| `v` | número | Versión del protocolo: `1`. |
| `so` | `"ios"` o `"android"` | Sistema de quien lo manda, para dar mensajes claros. |
| `emitiendo` | `true` o `false` | **Solo lo manda una cámara** (obligatorio en ella): `true` mientras está capturando y aceptando espectadores (el estado que la persona ve como "Emitiendo"), tenga o no espectadores conectados. |

Un `hola` con `v` distinto de `1` se trata como versión distinta: se cierra y se enseña
"Actualiza la app en los dos dispositivos". Un `hola` mal formado (sin `papel` o con otro valor,
sin `id` o que no sea de 16 caracteres hex en minúsculas, sin `v` o `so`, o una cámara sin
`emitiendo`) cierra la conexión sin enseñar nada.

### `lleno` — la cámara ya tiene 3 espectadores (cámara → espectador)

```json
{"t":"lleno"}
```

La cámara lo manda en lugar de la oferta y cierra. El espectador lo dice en pantalla y no
reintenta enseguida.

### `oferta` — oferta de WebRTC (cámara → espectador)

```json
{"t":"oferta","sdp":"v=0\r\no=- …"}
```

`sdp` es la descripción de sesión (SDP) de WebRTC, completa y **con los candidatos dentro**: no
hay mensajes aparte con candidatos sueltos (lo que en WebRTC se llama *trickle ICE*). La cámara
espera a reunir sus candidatos antes de mandarla.

### `respuesta` — respuesta de WebRTC (espectador → cámara)

```json
{"t":"respuesta","sdp":"v=0\r\no=- …"}
```

Igual: completa, con los candidatos dentro.

## 8. Después del saludo

Según los dos `hola`:

- **Espectador que llama a una cámara**: un espectador cuenta para el máximo de 3 desde que la
  cámara descifra su `hola`. Si con él ya serían más de 3, la cámara manda `lleno` y cierra. Si
  no, manda `oferta` en seguida y el espectador contesta con `respuesta`.
  - Si la `respuesta` no ha llegado 10 s después de mandar la `oferta`, la cámara cierra esa
    conexión y el hueco queda libre.
  - Si el espectador no recibe la `oferta` en los 10 s siguientes al final del saludo (haber
    descifrado el `hola` de la cámara), cierra y vuelve a buscar.
  - Cuando WebRTC queda conectado, quien llama cierra la conexión TCP (y quien escucha puede
    cerrarla también). Desde ahí el único enlace entre los dos es el canal `control`.
- **Cámara que llama a una cámara**: es la comprobación de la sección 10. No se manda nada más;
  cada una aplica la regla con el `hola` de la otra y quien llama cierra.
- Cualquier otra combinación (por ejemplo, quien escucha dice ser `"espectador"`) es un error:
  se cierra.

### WebRTC

- La cámara hace la oferta: solo envía, con una pista de vídeo y una de audio. El espectador
  responde: solo recibe. Una conexión WebRTC por espectador.
- Sin servidores ICE (`iceServers` vacío): ni STUN ni TURN.
- Vídeo H.264, con VP8 como alternativa (hay móviles Android sin H.264 por hardware). La cámara
  ofrece los dos. Audio Opus.
- Antes de mandar la oferta o la respuesta, y al recibirlas, se filtra el SDP con las reglas de
  red local (sección 9).
- La cámara crea el canal de datos `control`, ordenado y fiable, en la oferta.
- Si la conexión se cae, el espectador vuelve a buscar la cámara en la wifi y repite todo desde
  el saludo.

### Mensajes por el canal de datos `control`

Mismo formato (JSON con `t`, orden y espacios libres, `t` desconocido ignorado). No van cifrados
con las claves de sesión: WebRTC ya cifra el canal.

**`latido`** — cámara → espectador, cada 2 s:

```json
{"t":"latido","emite":true,"motivo":null,"noche":false,"lente":"trasera","soloSonido":false,"calor":false}
```

| Campo | Tipo | Qué es |
|---|---|---|
| `emite` | booleano | Si la cámara está emitiendo. |
| `motivo` | texto o `null` | Si no emite, por qué (un identificador corto que pone la app cámara); `null` si emite. Un espectador que no conoce el valor enseña un texto genérico. |
| `noche` | booleano | Si el modo noche está aplicado de verdad en la cámara. |
| `lente` | texto | La lente en uso, por ejemplo `"trasera"` o `"delantera"`. Un valor desconocido se enseña de forma genérica. |
| `soloSonido` | booleano | Si solo va sonido (por ejemplo, el móvil cámara está bloqueado y el sistema corta el vídeo). |
| `calor` | booleano | Si el sistema avisa de temperatura alta y la cámara ha bajado la calidad. |

El espectador da la alarma si pasan 8 s sin latido, o si un latido dice `"emite":false`.

**`noche`** — espectador → cámara, para pedir el modo noche:

```json
{"t":"noche","on":true}
```

Gana la última petición, venga del espectador que venga. Todas las pantallas enseñan lo que dice
el campo `noche` del latido (lo aplicado de verdad), no lo pedido.

## 9. Solo red local

Ninguna app acepta ni ofrece nada fuera de la red de casa. Son las mismas reglas que la web
(`src/lan.ts`, probadas en `tests/lan.test.ts`).

### Direcciones de red local

Las direcciones se comparan después de quitar el espacio en blanco de alrededor y pasarlas a
minúsculas (así `FE80::1` vale igual que `fe80::1`). Una dirección es de red local si es:

- IPv4 `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16` (enlace local) o
  `127.0.0.0/8`. La IPv4 son 4 números de 1 a 3 cifras decimales, de 0 a 255, separados por
  puntos; los ceros delante se aceptan y se leen en decimal (`192.168.001.020` es
  `192.168.1.20`). Esto es para candidatos y SDP; la pista `en` del enlace es más estricta
  (sección 4);
- IPv6 `fe80::/10` (enlace local), `fc00::/7` (privadas) o `::1`; se ignoran los corchetes
  (`[fe80::1]`) y la zona (`fe80::1%en0`);
- un nombre mDNS acabado en `.local` (letras, cifras y guiones, separados por puntos, por ejemplo
  `0b6c8d3e-1234-4c3a-9d2e-1f2a3b4c5d6e.local`), sin distinguir mayúsculas.

Todo lo demás **no**: IPv4 pública, CGNAT (`100.64.0.0/10`), IPv6 global, IPv4 dentro de IPv6
(`::ffff:192.168.1.1`, por prudencia), `0.0.0.0`, `::`, `localhost`, la cadena vacía y cualquier
cosa mal escrita (`256.1.1.1`, `192.168.1`).

### Candidatos

Un candidato ICE (`candidate:<fundación> <componente> <transporte> <prioridad> <dirección>
<puerto> typ <tipo> …`) solo se acepta si su tipo es `host` y su dirección es de red local. Los
de tipo `srflx`, `prflx` y `relay` se descartan siempre, aunque la dirección sea privada.

### Filtrar el SDP

Antes de mandar un SDP y al recibirlo:

- se quita cada línea `a=candidate:` que no cumpla la regla anterior;
- en las líneas `c=IN IP4 <dir>` / `c=IN IP6 <dir>` y `a=rtcp:<puerto> IN IP4|IP6 <dir>`, si la
  dirección no es de red local ni un marcador (`0.0.0.0` o `::`), se cambia por `IN IP4 0.0.0.0`;
- todo lo demás queda igual, byte a byte, con sus finales de línea.

### La ruta elegida

Cuando WebRTC elige la pareja de candidatos, se mira la dirección **del otro lado**: si es de red
local, o es IPv6 de la misma `/64` que la dirección propia (los primeros 64 bits iguales), la ruta
es local. Si no, se cierra la conexión. Si no se ve la dirección del otro lado, no se decide nada.

## 10. Encontrarse en la wifi

### La cámara

- Escucha en TCP 48612. Si está ocupado, en el puerto que dé el sistema.
- Se anuncia con DNS-SD: tipo `_dtl-babymon._tcp`, nombre de instancia de 8 caracteres hex al
  azar, nuevo en cada arranque, y un registro TXT `v=1`. El puerto anunciado es el real. No
  anuncia nada que distinga una casa de otra.
- Acepta como mucho 3 espectadores, contados desde que descifra su `hola` (sección 8); al cuarto
  le manda `lleno`.

### El espectador

- Busca instancias de `_dtl-babymon._tcp` y prueba el saludo con cada una que vea. Solo la cámara
  de su casa lo completa; con las demás falla el descifrado del primer `hola` y se descartan sin
  decir nada. No filtra por el TXT: si la versión es otra, el saludo en claro lo dirá.
- A la vez prueba la **última dirección conocida** de la cámara: la pista `en` del QR la primera
  vez, y después la de la última conexión que funcionó. Sirve en wifis que dejan hablar a los
  dispositivos pero no dejan pasar el descubrimiento. El usuario no ve nada de esto.
- Gana el primer saludo completo; los demás intentos se cierran.

### Dos cámaras con el mismo código

Antes de anunciarse, una cámara busca como un espectador más y llama a cada instancia que vea,
con `"papel":"camara"` en su `hola`. Si otra completa el saludo, ya hay otra cámara de la misma
casa. Con los dos `hola` (`id` y `emitiendo`), cada una decide igual:

- si una emite y la otra no, **cede la que no emite**;
- si las dos emiten, o ninguna, **cede la de `id` mayor**, comparando los `id` como texto (son
  16 caracteres hex en minúsculas, así que es lo mismo que compararlos como números).

La que cede deja de emitir y lo dice: "Ya hay otra cámara emitiendo con el mismo QR." Además:

- deja de escuchar (cierra el puerto TCP), retira su anuncio DNS-SD y cierra todas sus conexiones
  (las TCP y las de WebRTC con espectadores);
- no vuelve a escuchar ni a anunciarse hasta que la persona la pone otra vez a emitir.

Un espectador al que se le cierra la conexión así no hace nada especial: vuelve a buscar, como
tras cualquier corte, y encuentra la otra cámara.

La regla también vale si las dos llegan a hablarse a la vez en las dos direcciones: las dos llegan
a la misma conclusión. No se depende de cómo renombra cada sistema los servicios con el mismo
nombre.

## 11. Qué hacer ante cada error

En todos los casos se cierra la conexión TCP. Lo que cambia es qué se enseña.

| Situación | Qué hace quien lo detecta |
|---|---|
| El primer marco mide menos de 5 bytes o no empieza por `DTLB` | Cerrar sin responder. Nada en pantalla: no era una de nuestras apps. |
| Versión distinta en el saludo en claro (o `v` distinto de 1 en el `hola`) | Quien escucha manda su saludo en claro y cierra; quien llama cierra. Los dos enseñan "Actualiza la app en los dos dispositivos". El espectador deja de buscar esa cámara. |
| Saludo en claro de versión 1 que no mide 37 bytes | Cerrar. Nada en pantalla. |
| `hola` mal formado | Cerrar. Nada en pantalla. |
| Sin `respuesta` 10 s después de la `oferta` (cámara) / sin `oferta` 10 s después del saludo (espectador) | Cerrar. La cámara libera el hueco; el espectador vuelve a buscar. |
| Otra cámara con el mismo código gana la regla de la sección 10 | Dejar de emitir, dejar de escuchar y anunciarse, cerrar todo y enseñar "Ya hay otra cámara emitiendo con el mismo QR." |
| Enlace con `v` mayor que 1 | No se usa. "Actualiza la app en los dos dispositivos". |
| Un mensaje cifrado no se descifra (no auténtico) | Cerrar. Nada en pantalla: suele ser una cámara de otra casa. El espectador sigue buscando. |
| Marco de más de 65 536 bytes | Cerrar sin leerlo (se comprueba antes que todo lo demás). |
| Pasan 5 s sin completar el saludo | Cerrar. El espectador sigue buscando. |
| JSON mal formado o un mensaje conocido incompleto | Cerrar. |
| `lleno` | El espectador enseña que la cámara está completa (3 espectadores). |
| Ruta de WebRTC fuera de la red local | Cerrar la conexión WebRTC. |

## 12. Vectores de prueba

`docs/protocolo-apps-vectores.json` tiene valores calculados con la implementación de referencia.
Cada app debe pasarlos en sus pruebas automáticas. Los bytes van en hex (minúsculas).

| Clave | Qué comprobar |
|---|---|
| `version` | `1`. |
| `houseKey[]` | `{code, key}`: la clave de casa de cada código es `key`. |
| `sessionKeys[]` | `{houseKey, clientNonce, serverNonce, c2s, s2c}`: con esa clave de casa y esos azares salen esas dos claves. |
| `frames[]` | `{key, counter, plaintext, frame}`: cifrar `plaintext` con `key` y `counter` y ponerlo en un marco da `frame` exacto; y abrir la carga de `frame` (sin los 4 primeros bytes) da `plaintext`. Hay contadores 0, 1, 2 y 4 294 967 296 (comprueba que el contador ocupa los 8 bytes). |
| `handshake` | Un espectador (`clientHello`) llama a una cámara (`serverHello`) con el código `code` y los azares `clientNonce` y `serverNonce`. `bytesClientToServer` son los bytes exactos que manda quien llama (su saludo en claro y su `hola` cifrado, cada uno en su marco); `bytesServerToClient`, los de quien escucha. `clientHello` y `serverHello` son los textos JSON exactos que se cifraron. |
| `links[]` | `{text, code, hint}`: leer `text` como enlace (sección 4) da ese código y esa pista (`hint` es `null` o `{host, port}`). |
| `badLinks[]` | `{text, error}`: leer `text` falla con `"invalid"` (inválido) o `"newerVersion"` (versión más nueva). |

Cómo usarlos:

- **Cifrado y marcos**: con `frames` y `handshake` se comprueba byte a byte lo que se manda. Para
  reproducirlos hay que poder fijar el azar del saludo desde las pruebas.
- **Recepción**: dando a la app, como si vinieran de la red, los bytes de `bytesServerToClient`
  (siendo quien llama, con `clientNonce` fijo) debe sacar `serverHello`; y al revés con
  `bytesClientToServer`. Prueba también a darle los bytes de uno en uno, para comprobar que
  acumula los marcos partidos.
- **JSON**: los textos de los vectores son los que mandó la referencia. Una app que serialice en
  otro orden o con espacios produce otros bytes cifrados y está bien igualmente: lo que se
  comprueba byte a byte es el cifrado de un texto dado, no cómo se escribe el JSON.

Valores para empezar (también están en el archivo):

- Código `abcdefghjkmnpqrstuvw` → clave de casa
  `9c7a840c21ea123cbde2027ce3cb4db8be0a65257f7a30a1935d7bb7db0abb07`.
- Azar de quien llama `00 01 … 1f`, de quien escucha `20 21 … 3f` → `c2s` =
  `c5e6d0b2091654678623d7289bc0eeaf3529838b572a417c05ed3fa22b34cffd`, `s2c` =
  `ac14b914632cbd941e6de6f875dd2434301903c5398d644ac4f86a1b4873a2df`.
- El `hola` `{"t":"hola","papel":"espectador","id":"0123456789abcdef","v":1,"so":"ios"}` (74 bytes)
  cifrado con `c2s` y el contador 0 → carga de 90 bytes que empieza por `9039beda2dbb66e1` y
  termina en `c11fa5e23dcf09`; en su marco, 94 bytes que empiezan por `0000005a`.

Para regenerar el archivo tras cambiar la referencia: `npm run protocolo:vectores` (hace falta
Node 22.18 o posterior, porque ejecuta directamente los `.ts` de la referencia). El script se
niega a escribir si los valores de arriba no salen. `npm test` falla si el archivo y la referencia
no coinciden.

## 13. Versiones

Este documento es la versión 1. Un cambio que una app v1 no entienda (otro formato de marco, otras
claves, otro saludo) sube la versión del saludo en claro, la del enlace (`v`) y la del `hola`. Un
mensaje nuevo o un campo nuevo que se puede ignorar no la sube.
