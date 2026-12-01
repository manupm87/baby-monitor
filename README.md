# Monitor de bebé

Una web para usar un iPhone como cámara de bebé dentro de casa.
Un móvil graba con la cámara y el micrófono. Los demás dispositivos abren la misma web y ven y oyen al bebé.
El vídeo y el audio van de un dispositivo a otro por la wifi de casa.

Web: https://manupm87.github.io/baby-monitor/

Es una ayuda hecha en casa. No es un dispositivo de seguridad certificado.
No sustituye a vigilar al bebé.

## Estado

Es una primera versión. Hoy hace esto: crear la casa, añadir dispositivos con un QR, emitir desde el móvil cámara y verlo en los demás.
El móvil cámara mantiene la pantalla encendida (si Safari lo permite), oscurece la pantalla si nadie la toca, y vuelve a abrir la cámara sola si deja de grabar.
El espectador avisa si pierde la señal: pantalla roja con "SIN SEÑAL", el motivo y una alarma que pita.

Todavía no hace esto (está previsto):

- Seguir sonando con el móvil espectador bloqueado.
- Mostrar el nivel de ruido.
- Ajustar el brillo.

No cuentes con nada de esa lista hasta que este apartado diga que ya funciona.

## Cómo se usa

1. En el móvil cámara, abre la web en Safari y pulsa "Crear casa aquí (móvil cámara)".
   Se crea el código de casa y se guarda en ese móvil.
2. Pulsa "Añadir dispositivo (QR)". Sale un código QR.
3. Escanea ese QR con la cámara del otro dispositivo y abre el enlace en Safari.
   El código de casa queda guardado también en ese dispositivo.
4. En el móvil cámara, pulsa "Cámara" y permite el acceso a la cámara y al micrófono.
   Arriba se lee "Grabando · 0 viendo". El número sube con cada espectador.
   A los 10 segundos sin tocarla, la pantalla se pone negra con el estado muy tenue. Un toque la vuelve a mostrar.
5. En el otro dispositivo pulsa "Ver" y después "Toca para ver".
   Mientras busca, pone "Buscando la cámara…". Cuando llega el vídeo, pone "En directo".

En el móvil cámara, "Volver" deja de grabar. Para añadir más dispositivos mientras graba, pulsa "Añadir dispositivo (QR)" en esa misma pantalla. Un toque cierra el QR. La grabación no se para.
"Cambiar cámara" pasa de la cámara trasera a la delantera y al revés.

Si el móvil cámara no puede mantener la pantalla encendida, lo dice: "Este navegador no puede mantener la pantalla encendida. Desactiva el bloqueo automático en Ajustes."
Si dice "Ya hay otra cámara en esta casa", hay dos móviles en modo cámara con el mismo código.

El espectador da la alarma si pasan 8 segundos sin noticias de la cámara, si la cámara dice que ha dejado de grabar o si la cámara se va.
"Silenciar alarma" para el pitido, pero el aviso rojo sigue hasta que vuelve la señal. Si se vuelve a perder, vuelve a pitar.
Con el móvil espectador bloqueado, iOS puede retrasar o callar la alarma. Falta comprobarlo en un iPhone de verdad.
Si a los 30 segundos no encuentra la cámara, lo dice y explica qué revisar, sin alarma.

Debajo del vídeo hay una línea de diagnóstico, por ejemplo "Ruta: host → host · solo red local".
Si dice "¡NO es solo red local!", el vídeo no va solo por la wifi de casa.

"Volver" lleva a la pantalla de inicio. "Olvidar esta casa" borra el código de ese dispositivo.

## Requisitos

- Todos los dispositivos en la misma wifi. Las redes de invitados no sirven. Tampoco las redes con "aislamiento de clientes".
- El iPhone cámara enchufado, con la web en primer plano.
  La web mantiene la pantalla encendida sola. Solo si sale el aviso de que no puede, desactiva el bloqueo automático en Ajustes.
- En iPhone, los espectadores usan Safari. No la abras como app desde la pantalla de inicio.
- Internet en el momento de conectar. Después ya no hace falta.

## Qué viaja por internet y qué no

Los dispositivos se encuentran a través de relés públicos de Nostr (con la librería Trystero).
Por ahí solo pasa el saludo para conectarse: unos pocos KB, cifrados con el código de casa.

El vídeo y el audio no pasan por internet. Van directos de un dispositivo a otro por la wifi.
La web no configura servidores ICE, STUN ni TURN, así que no hay camino para el vídeo fuera de la red local.

El código de casa se crea en el móvil cámara y se comparte con el QR.
Viaja solo en el fragmento de la URL (la parte tras `#`), que el navegador no envía al servidor.
Cada dispositivo lo guarda para la próxima vez.

## Prueba con dos iPhones

1. iPhone A, en Safari: abrir la web → "Crear casa aquí (móvil cámara)" → "Cámara" → permitir cámara y micro.
2. En A, sin salir de la cámara: "Añadir dispositivo (QR)". Con la cámara del iPhone B, escanear y abrir en Safari. En A, tocar el QR para cerrarlo.
3. En B: "Ver" → "Toca para ver". ¿Aparece el vídeo? ¿Cuánto tarda? ¿Se oye?
4. ¿Qué dice la línea "Ruta" en B?
5. Bloquear B: ¿sigue sonando el audio?
6. Con datos móviles desactivados y solo wifi en ambos: ¿sigue igual?
7. En A, con el bloqueo automático activado en Ajustes: ¿sale el aviso de la pantalla encendida? Dejar A 10 minutos sin tocar: ¿sigue la pantalla encendida (negra, con el estado tenue) y B sigue viendo?
8. En A: "Cambiar cámara". ¿B ve la otra cámara sin tener que volver a conectar?
9. Con A emitiendo, abrir la cámara del iPhone (la app) un momento y volver a Safari. ¿A vuelve a grabar sola en unos segundos? ¿B vuelve a ver?
10. Con B en directo, cerrar Safari en A. ¿B se pone en rojo con "SIN SEÑAL" y pita en menos de 15 segundos? Repetir con B bloqueado y con el interruptor de silencio de B puesto: ¿pita igual?

## Desarrollo

```sh
npm install
npm run dev        # servidor local
npm test           # pruebas de unidad (Vitest)
npm run test:e2e   # prueba de humo (Playwright); usa relés públicos, no corre en CI
```

`npm run build` deja la web en `dist/`.
Cada push a `main` la publica en GitHub Pages con `.github/workflows/pages.yml`.
