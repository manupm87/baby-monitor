# Monitor de bebé

Una web para usar un iPhone como cámara de bebé dentro de casa.
Un dispositivo, la cámara, emite en directo con su cámara y su micrófono. Los demás dispositivos, los espectadores, abren la misma web y ven y oyen al bebé.
Nada se graba ni se guarda: el vídeo y el sonido viajan en directo, cifrados, directamente entre los dispositivos por la wifi de casa; internet solo se usa para que los dispositivos se encuentren.

Web: https://manupm87.github.io/baby-monitor/ (la página de presentación; en inglés, en [`en/`](https://manupm87.github.io/baby-monitor/en/)).
Versión web, la que se usa: https://manupm87.github.io/baby-monitor/app/

Es una ayuda hecha en casa. No es un dispositivo de seguridad certificado.
No sustituye a vigilar al bebé.

<p>
  <img src="docs/img/inicio.png" alt="Pantalla de inicio: «Espectador» y «Cámara»" width="260">
  <img src="docs/img/ver.png" alt="Espectador en directo, con las barras de sonido y el modo noche" width="260">
  <img src="docs/img/camara.png" alt="La cámara emitiendo, con «Girar», «Noche» y «Añadir»" width="260">
</p>

## La web: página de presentación y versión web

La web tiene tres páginas:

- La raíz es la **página de presentación**, en español: qué es, cómo funciona (con una animación del emparejamiento), las funciones (cada una con su demostración animada), la privacidad, las versiones (la versión web, la aplicación para iPhone y la de Android), los requisitos y las preguntas frecuentes. La misma página en inglés está en `en/`.
  Es HTML estático, sin scripts que pinten nada: se genera al construir desde `src/landing/` (los textos, en `src/landing/texts/es.ts` y `en.ts`).
  Las animaciones son solo CSS, sin librerías: corren mientras están a la vista y se quedan quietas con «reducir movimiento» activado en el sistema.
- `app/` es la **versión web** («lite»): la aplicación de siempre, la que emite y la que mira. Todo lo que sigue en este documento habla de ella.

La versión web vivía antes en la raíz, y lo que ya estaba repartido sigue funcionando:

- Un enlace de emparejamiento antiguo (el QR o «Copiar enlace» de antes, con `#casa=…` en la raíz) lleva a la versión web con el mismo código. Los enlaces nuevos apuntan ya a `app/`.
- Un dispositivo ya vinculado que abre la raíz va directo a la versión web. Para ver la página de presentación desde él, «Acerca de» en el inicio de la versión web (abre la raíz con `?info`, que evita ese salto).

La página de presentación no redirige por idioma: si el navegador prefiere el otro idioma, lo ofrece en una línea arriba. No guarda nada; la raíz solo lee si el dispositivo está vinculado.

La aplicación para iPhone está en desarrollo (rama `construccion`) y la página la presenta así, sin fecha y sin enlace de descarga.
El día que tenga ficha en el App Store, basta con poner su dirección en `APP_STORE_URL` (`src/landing/site.ts`): la página cambia «En desarrollo» por el botón de descarga. Los textos de esa tarjeta hablan de intenciones («esto es lo que buscamos»); ese día hay que repasarlos.
La aplicación y la versión web no se emparejan entre sí.
La aplicación para Android sale como «Desarrollo futuro»: vendrá después de la de iPhone, y aún no ha empezado ni tiene fecha.

## Estado

Es una primera versión. Hoy hace esto: emitir desde la cámara, vincular los espectadores con un QR y ver la emisión en ellos.
La cámara mantiene la pantalla encendida (si Safari lo permite), la atenúa si nadie la toca, y vuelve a abrir su cámara sola si deja de emitir.
El espectador avisa si pierde la señal: una capa roja con "Sin señal", el motivo y una alarma que pita. También si su propio sonido se para y no vuelve en 5 segundos.
El espectador tiene unas barras de sonido con los últimos 12 segundos (cada barra, lo más alto de su medio segundo), un deslizador de brillo para la imagen, y también mantiene la pantalla encendida mientras se ve.
El sonido del espectador va aparte de la imagen para que pueda seguir sonando con el dispositivo bloqueado. Falta comprobarlo en un iPhone de verdad.

"Modo noche" es experimental: pide a la cámara menos fotogramas por segundo para que cada uno reciba más luz, y aclara la imagen en el espectador.
No es visión nocturna: el iPhone no tiene infrarrojos, y en total oscuridad no se verá nada.

## Cómo se usa

1. En el dispositivo que se queda con el bebé, abre la versión web en Safari (desde la página de presentación, "Usar la versión web") y pulsa "Cámara". Permite el acceso a la cámara y al micrófono.
   Sobre la vista previa se leen "Emitiendo" y "Espectadores: 0". El número sube con cada espectador.
   Si la cámara no emite, la primera píldora dice "Detenida" en rojo y el motivo sale en un aviso debajo.
2. La primera vez, en cuanto emite, sube sola una hoja con el código QR: "Añadir espectador".
   La cámara ya guarda su código de emparejamiento para la próxima vez; las siguientes veces el QR no sale solo.
3. Escanea ese QR con la cámara del otro dispositivo y abre el enlace en Safari.
   Para un ordenador, o para enviarlo por un mensaje, pulsa "Copiar enlace" en esa misma hoja: es el mismo enlace del QR. Quien lo tenga y esté en tu wifi puede ver y oír.
   El enlace abre directamente el espectador y el dispositivo queda vinculado.
   Si el enlace te llega en un mensaje y no se abre solo, abre la versión web, pulsa "Espectador", pégalo en el campo de la hoja y pulsa "Vincular".
   En la cámara, "Cerrar" o un toque fuera de la hoja cierran el QR; si no, se cierra solo al minuto.
   A los 10 segundos sin tocarla, la pantalla se pone negra con el estado muy tenue. Un toque la vuelve a mostrar.
4. En el otro dispositivo pulsa "Toca para ver" (hace falta un toque para que suene).
   Mientras busca, pone "Buscando la cámara…". Cuando llega el vídeo y suena, pone "En directo".
   Las siguientes veces basta con abrir la web y pulsar "Espectador" (un dispositivo vinculado llega a la versión web aunque abra la raíz).
5. Debajo del vídeo están las barras de sonido, "Modo noche" y el brillo. Alrededor del vídeo, un halo ámbar se enciende con el ruido.
   El brillo va de 100 % a 300 % y el dispositivo lo recuerda.
   "Modo noche" se lo pide a la cámara. Debajo se lee lo que la cámara ha hecho de verdad: "Modo noche: activado" o "Modo noche: desactivado".
   Si la cámara no puede, a los 6 segundos sale "La cámara no admite el modo noche."
   Con el modo noche activado, la imagen lleva más contraste y el brillo sube al menos a 200 %; al quitarlo, el brillo vuelve a como estaba.
   El modo noche se cambia desde la cámara o desde cualquier espectador: gana la última pulsación, y todas las pantallas enseñan lo que la cámara ha aplicado de verdad.
   El botón de la esquina del vídeo lo pone a pantalla completa (también con el dispositivo girado): arriba quedan el estado y el botón para salir, que se apartan a los 3 segundos hasta el siguiente toque, y abajo un resplandor ámbar sigue al ruido. Si salta el aviso rojo, la pantalla completa se quita sola.

Si otra aplicación o una llamada se queda con el sonido del espectador, el monitor deja de sonar y deja de poner "En directo" ("Sin sonido en este dispositivo · reintentando…").
La web vuelve a intentar el sonido sola cada segundo, y si a los 5 segundos sigue sin sonar, pone la pantalla roja con "El sonido se ha detenido en este dispositivo" y pita (si el dispositivo deja sonar la alarma). Cuando el sonido vuelve, se quita sola. Si el navegador pide un toque, sale "Toca para ver".
Con el dispositivo bloqueado, iOS puede suspender la página: entonces ni reintenta ni pita. Falta comprobarlo en un iPhone de verdad.
En el espectador bloqueado, los botones de reproducir y pausar de la pantalla de bloqueo deberían volver a poner el sonido (no se puede pausar al bebé por accidente). Falta comprobarlo en un iPhone de verdad.

En la cámara, el botón de volver (la flecha arriba a la izquierda) deja de emitir. Para añadir más espectadores mientras emite, pulsa "Añadir" en esa misma pantalla. "Cerrar" o un toque fuera cierran el QR. La emisión no se para.
En un dispositivo que aún no está vinculado, el inicio enseña tres pasos para empezar y "Espectador" dice "Primero, escanea el QR de la cámara"; al pulsarlo no abre el espectador: una hoja lo explica y deja pegar el enlace. Si el enlace no vale, lo dice y no guarda nada.
"Girar" (cambiar cámara) pasa de la cámara trasera a la delantera y al revés. Mientras arranca la otra cámara, los espectadores pueden pitar un par de segundos.
En la cámara, "Detalles técnicos" (plegado, bajo los botones) tiene la línea "Controles de cámara: …", que dice qué ajustes ofrece su cámara (por ejemplo frameRate y su rango). Sirve para saber cuánto puede hacer el modo noche.

Si la cámara no puede mantener la pantalla encendida, lo dice: "Este navegador no puede mantener la pantalla encendida. Desactiva el bloqueo automático en Ajustes."
Si dice "Ya hay otra cámara emitiendo con el mismo QR.", hay dos dispositivos en modo cámara con el mismo código de emparejamiento.

El espectador da la alarma si pasan 8 segundos sin noticias de la cámara, si la cámara dice que ha dejado de emitir, si la cámara se va o si su propio sonido lleva 5 segundos parado.
La alarma suena como un timbre suave de dos notas que se repite cada 4 segundos.
"Silenciar alarma" para el timbre, y la capa roja se recoge en una franja roja sobre el vídeo (con el motivo y "Alarma silenciada") que sigue hasta que vuelve la señal. Si se vuelve a perder, vuelve a sonar.
Con el espectador bloqueado, iOS puede retrasar o callar la alarma. Falta comprobarlo en un iPhone de verdad.
Si a los 30 segundos no encuentra la cámara, lo dice y explica qué revisar, sin alarma.
Si encuentra la cámara pero esta dice que no emite, lo dice ("La cámara ha dejado de emitir"), también sin alarma.

Sobre el vídeo, una píldora dice por dónde va: "Solo red local" (verde), "Fuera de la red local" (roja) o "Red sin comprobar" (gris).
Al tocarla sale la línea de diagnóstico, por ejemplo "Ruta: host → host · solo red local" (si está en rojo, sale sola).
"solo red local" sale solo si el navegador enseña la dirección del otro dispositivo y es de la red de casa (privada, un nombre ".local" o de la misma red IPv6).
Si la oculta, dice "sin comprobar".
Si dice "¡NO es solo red local!", el vídeo no va solo por la wifi de casa (la web cierra esas conexiones en cuanto las ve).

El botón de volver (la flecha) lleva a la pantalla de inicio. En la pantalla de inicio, abajo del todo, "¿Cómo funciona?" lo explica en una hoja, "Privacidad" dice qué se guarda y qué pasa por internet, "Acerca de" lleva a la página de presentación, y la última línea avisa de que es un apoyo y no un producto sanitario (el espectador lo dice también antes del primer toque). "Desvincular este dispositivo" pide confirmación y borra el código de emparejamiento solo de ese dispositivo: los demás siguen vinculados entre sí. Para volver a ver en él, hay que escanear de nuevo el QR de la cámara; si en él se pulsa "Cámara", se crea un emparejamiento nuevo y hay que volver a añadir los espectadores.

## Requisitos

- Todos los dispositivos en la misma wifi. Las redes de invitados no sirven. Tampoco las redes con "aislamiento de clientes".
- El iPhone cámara enchufado, con la web en primer plano.
  La web mantiene la pantalla encendida sola. Solo si sale el aviso de que no puede, desactiva el bloqueo automático en Ajustes.
- En iPhone, los espectadores usan Safari. No la abras como aplicación desde la pantalla de inicio.
- iOS 16.4 o posterior. Solo se prueba en los dispositivos de la lista de pruebas de abajo; en otros, sin comprobar.
- Internet en el momento de conectar. Una vez conectados, el vídeo y el audio siguen sin internet.
  Pero volver a conectar (recargar la cámara, un espectador que entra o vuelve) necesita internet otra vez.
- Tras una actualización de la web, recarga la página en todos los dispositivos. Una página antigua no encuentra a una nueva.
- El sonido del espectador es de la web solo mientras nadie más lo use: una llamada u otra aplicación con sonido lo paran (ver arriba).

## Qué viaja por internet y qué no

Los dispositivos se encuentran a través de relés públicos de Nostr (con la librería Trystero).
La lista de relés es nuestra (`src/relays.ts`): cinco a la vez, y basta con que uno funcione.
Si por ahí no aparece la cámara, hay una vía de reserva: rastreadores públicos de WebTorrent (también en `src/relays.ts`).
La cámara está siempre en las dos (en la de reserva solo escucha); el espectador prueba la de reserva si en 20 segundos no encuentra la cámara por Nostr, y va alternando hasta encontrarla.
Por cualquiera de las dos solo pasa el saludo para conectarse: unos pocos KB, cifrados con el código de emparejamiento.

El vídeo y el audio van directos de un dispositivo a otro, sin servidores en medio.
La web no configura servidores ICE, STUN ni TURN. Además, solo ofrece y solo acepta direcciones de la red local (las privadas de casa y los nombres ".local"), rechaza cualquier otra ruta y cierra una conexión si ve que el otro dispositivo no está en la red local.
Si el navegador oculta la dirección del otro dispositivo, la web no puede ver la ruta: por eso la línea de diagnóstico puede decir "sin comprobar".

El código de emparejamiento se crea solo en la cámara la primera vez que se pulsa "Cámara" y se comparte con el QR.
Viaja solo en el fragmento de la URL (la parte tras `#`), que el navegador no envía al servidor.
Cada dispositivo lo guarda para la próxima vez (en `localStorage`, `bm.casa`; "Desvincular este dispositivo" lo borra).
Además, el espectador recuerda el brillo (`bm.brillo`). Nada más: Trystero va sin identidad persistente, así que no queda nada en IndexedDB.
Sin cuentas, sin cookies, sin analítica y sin publicidad. Los relés y el alojamiento de la web ven la dirección IP, como con cualquier web.

## Prueba con dos iPhones

### Primera ronda

Antes de empezar, recarga la web en todos los dispositivos (para que todos tengan la misma versión).

1. iPhone A, en Safari: abrir la web (si ya estaba vinculado, antes "Desvincular este dispositivo") → "Cámara" → permitir cámara y micro. ¿Sube sola la hoja del QR, "Añadir espectador"?
2. Con la cámara del iPhone B, escanear ese QR y abrir en Safari. ¿Abre directamente con "Toca para ver"? En A, cerrar el QR con "Cerrar".
3. En B: "Toca para ver". ¿Aparece el vídeo? ¿Cuánto tarda? ¿Se oye?
4. ¿Qué dice la píldora de red en B? Tocarla: ¿qué dice la línea "Ruta"?
5. Bloquear B: ¿sigue sonando el audio?
6. Con datos móviles desactivados y solo wifi en ambos: ¿sigue igual?
7. En A, con el bloqueo automático activado en Ajustes: ¿sale el aviso de la pantalla encendida? Dejar A 10 minutos sin tocar: ¿sigue la pantalla encendida (negra, con el estado tenue) y B sigue viendo?
8. En A: "Girar". ¿B ve la otra cámara sin tener que volver a conectar? (Puede pitar un par de segundos mientras arranca.)
9. Con A emitiendo, abrir la cámara del iPhone (la aplicación) un momento y volver a Safari. ¿A vuelve a emitir sola en unos segundos? ¿B vuelve a ver?
10. Con B en directo, cerrar Safari en A. ¿B se pone en rojo con "Sin señal" y pita en menos de 15 segundos? "Silenciar alarma": ¿queda la franja roja sobre el vídeo? Repetir con B bloqueado y con el interruptor de silencio de B puesto: ¿pita igual?
11. B con datos móviles y la wifi apagada: "Espectador" → "Toca para ver". Debe quedarse en "Buscando la cámara…" (el vídeo no puede ir por internet).
12. Con B en directo: hacer ruido junto a A. ¿Se oye en B a la vez que suben las barras de sonido y el halo?

### Segunda ronda

A es el iPhone cámara y B el espectador, como en la primera ronda. Los dos ya están vinculados: en A basta con "Cámara" y en B con "Espectador" → "Toca para ver".

1. Con B bloqueado, ¿sigue el audio pasados 10 minutos?
2. Bloquear A (la cámara): ¿salta la alarma en B? ¿Y con B también bloqueado?
3. Bajar el Centro de Control en A y volver: ¿se recupera solo?
4. Recibir una llamada en B y colgar: ¿vuelve el audio? ¿Durante la llamada, B se pone en rojo con "El sonido se ha detenido en este dispositivo"?
5. Dejarlo 30 minutos: ¿se calienta A? ¿Cuánta batería gasta enchufado?
6. En una habitación a oscuras, pulsar "Modo noche" en B: ¿pone "Modo noche: activado"? ¿Se ve mejor que sin él?
7. Apuntar qué dice la línea "Controles de cámara" en A (en "Detalles técnicos").
8. Con B bloqueado, pulsar pausa y después reproducir en la pantalla de bloqueo: ¿vuelve el sonido?
9. Poner música en otra aplicación de B: ¿se para el monitor? ¿Vuelve solo al quitar la música? ¿Pita a los 5 segundos?
10. Recargar la web en A (y volver a pulsar "Cámara"): ¿B vuelve a "En directo" solo, sin tocar?
11. Apagar la wifi de B y volver a encenderla: ¿B pita y después se recupera solo?
12. Una noche entera con A enchufado: ¿sigue B en directo por la mañana? ¿Ha pitado sin motivo?
13. Si la cámara de A falla o se corta, apuntar qué dice la línea "Captura:" en A, en "Detalles técnicos" (también se lee, tenue, con la pantalla atenuada).

## App nativa

Hay una app de iOS en preparación en `ios/` (ver `ios/README.md`): sin internet, se encuentran por la wifi con Bonjour. No habla con esta web.

## Desarrollo

```sh
npm install
npm run dev        # servidor local
npm test           # pruebas de unidad (Vitest)
npm run test:e2e   # prueba de humo (Playwright); usa relés públicos, no corre en CI
npm run relays:check              # ¿sirve cada relé de src/relays.ts para emparejar?
npm run relays:check -- --todos   # también los de la librería, para renovar la lista
npm run og                        # las imágenes para compartir de la página de presentación
```

`relays:check` abre dos navegadores aislados (Chromium de Playwright) que se emparejan usando un solo relé (o rastreador de la reserva), uno por uno.
Sale con error si los relés Nostr sanos de la lista bajan de `MIN_HEALTHY` (3 de 5): aún se empareja, pero toca renovar la lista. Los rastreadores se enseñan, pero no cuentan para el error.

`npm run build` deja la web en `dist/`: `index.html` y `en/index.html` (la página de presentación) y `app/index.html` (la versión web).
En `npm run dev` son las mismas rutas: `/`, `/en/` y `/app/`.
Las pruebas de la página de presentación (`tests/landing.test.ts` y `e2e/landing.spec.ts`) no necesitan relés.

`npm run og` vuelve a dibujar las imágenes que acompañan a un enlace compartido (`public/og-es.png` y `public/og-en.png`) a partir de la propia página; hay que repetirlo si cambian el título de la portada o la ilustración.
La dirección pública de la web está en `SITE_URL` (`src/landing/site.ts`): va en las etiquetas que piden una dirección completa. Cambia el día que haya dominio propio.
Cada push a `main` la publica en GitHub Pages con `.github/workflows/pages.yml`.
`.github/workflows/relays.yml` pasa `relays:check -- --todos` cada lunes y a mano desde la pestaña Actions; si falla, GitHub avisa por correo.

## Licencia

El código es público para que cualquiera pueda leerlo y comprobar lo que hace.
Se ofrece con la licencia [PolyForm Noncommercial 1.0.0](LICENSE.md): se puede usar, modificar y compartir para cualquier fin no comercial, conservando el aviso de la licencia.
El uso comercial necesita permiso de Dobra Tech Labs SL.
No es una licencia de código abierto en el sentido de la OSI: el código está disponible, pero no se puede vender ni explotar comercialmente.

Copyright 2026 Dobra Tech Labs SL.
