# Monitor de bebé

Una web para usar un iPhone como cámara de bebé dentro de casa.
Un móvil graba con la cámara y el micrófono. Los demás dispositivos abren la misma web y ven y oyen al bebé.
El vídeo y el audio van de un dispositivo a otro por la wifi de casa.

Web: https://manupm87.github.io/baby-monitor/

Es una ayuda hecha en casa. No es un dispositivo de seguridad certificado.
No sustituye a vigilar al bebé.

## Estado

Es una primera versión. Hoy hace esto: crear la casa, añadir dispositivos con un QR, emitir desde el móvil cámara y verlo en los demás.

Todavía no hace esto (está previsto):

- Mantener la pantalla encendida sola.
- Avisar con una alarma si se pierde la conexión.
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
5. En el otro dispositivo pulsa "Ver" y después "Toca para ver".
   Mientras busca, pone "Buscando la cámara…". Cuando llega el vídeo, pone "En directo".

En el móvil cámara, "Volver" deja de grabar. Para añadir más dispositivos después, pulsa "Volver", enseña el QR y vuelve a pulsar "Cámara".

Debajo del vídeo hay una línea de diagnóstico, por ejemplo "Ruta: host → host · solo red local".
Si dice "¡NO es solo red local!", el vídeo no va solo por la wifi de casa.

"Volver" lleva a la pantalla de inicio. "Olvidar esta casa" borra el código de ese dispositivo.

## Requisitos

- Todos los dispositivos en la misma wifi. Las redes de invitados no sirven. Tampoco las redes con "aislamiento de clientes".
- El iPhone cámara enchufado, con la web en primer plano y la pantalla encendida.
  Hoy la web no mantiene la pantalla encendida sola: desactiva el bloqueo automático en Ajustes.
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
2. En A: "Volver" → "Añadir dispositivo (QR)". Con la cámara del iPhone B, escanear y abrir en Safari. Después, en A, pulsar otra vez "Cámara" ("Volver" había parado la grabación).
3. En B: "Ver" → "Toca para ver". ¿Aparece el vídeo? ¿Cuánto tarda? ¿Se oye?
4. ¿Qué dice la línea "Ruta" en B?
5. Bloquear B: ¿sigue sonando el audio?
6. Con datos móviles desactivados y solo wifi en ambos: ¿sigue igual?

## Desarrollo

```sh
npm install
npm run dev        # servidor local
npm test           # pruebas de unidad (Vitest)
npm run test:e2e   # prueba de humo (Playwright); usa relés públicos, no corre en CI
```

`npm run build` deja la web en `dist/`.
Cada push a `main` la publica en GitHub Pages con `.github/workflows/pages.yml`.
