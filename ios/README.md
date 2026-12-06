# App nativa de iOS

La misma idea que la web, sin internet: la cámara se anuncia por Bonjour en la
wifi de casa, el saludo va cifrado con la clave del QR y el vídeo y el sonido
viajan por WebRTC directamente entre los dispositivos. No habla con la web.
Diseño: `docs/superpowers/specs/2026-12-05-app-nativa-design.md`. Protocolo
(el contrato con la futura app de Android): `docs/protocolo.md`.

## Cómo se usa

Sin pantalla de inicio: la app abre en el último modo usado y, la primera
vez, en cámara con su QR en una hoja a media altura (se baja deslizando; el botón
`Emparejar`, con el icono del QR, la vuelve a sacar). Para mirar, abre la app en otro móvil y
apunta su cámara a ese QR: al verlo, pasa sola a espectador de esa cámara
(también vale escanearlo con la cámara del iPhone). Una cámara con
espectadores conectados no hace caso a los QR. El menú `•••` de arriba a la
derecha tiene lo demás: compartir el enlace, pegar un enlace (para
probar), volver a ver la cámara de antes, usar el móvil como cámara u olvidar
la cámara que mira. Cada móvil guarda su propia clave de cámara aparte de la
de la cámara que mira, así que pasar de espectador a cámara nunca emite con
el QR de otro.

## Estado

El espectador tiene abajo una fila: Noche, Nana (suena en la cámara: tres
nanas de caja de música o ruido blanco, hasta 30 min; se eligen deslizando,
como los modos de la app Cámara), Hablar (mantener pulsado, como un walkie:
vibra al pulsar y al soltar, y mientras tanto calla al bebé en tu móvil), Foto
y Vídeo (de lo que llega, a la app Fotos). Al salir de la app, la imagen sigue
en una ventana flotante (Picture in Picture, como un vídeo de Safari: con X
para cerrarla y pausa), con "Sin señal" en rojo si se pierde. Mientras mira, hay una Live Activity en la pantalla de bloqueo y la
Dynamic Island: el estado, una foto de la cámara que se renueva cada 10 s y
botones de Noche y Nana (poner/parar y siguiente), que funcionan sin abrir la
app. La extensión (`BabyMonitorWidget/`) comparte con la app `Shared/` y la
carpeta del App Group `group.com.dobratechlabs.babymonitor`. Una cámara sin espectadores enseña un visor de QR: ahí se pone el QR
de otra cámara para pasar a mirarla.

Hace: cámara → espectador con vídeo, sonido, QR, latidos, "Sin señal" en
pantalla y reconexión sola; modo noche (exposición larga y más brillo en la
cámara, pedido desde cualquier lado); y la cámara puede ir a segundo plano o
bloquearse: sigue el sonido, sin imagen (iOS no deja usar la cámara entonces),
y el espectador lo dice sin dar la alarma. Una llamada que se queda el
micrófono de la cámara sí da "Sin señal". El espectador sigue oyendo con la
pantalla bloqueada; si pierde la señal suena el timbre de la web (con
"Silenciar alarma") y, si no está a la vista, manda una notificación. Si iOS lo
suspende o lo cierra, una notificación programada que se va aplazando salta
sola a los 30 s.

Falta: barras de sonido, brillo del espectador, aviso de caducidad. Falta probarlo todo en dos dispositivos
de verdad.

## Instalar en un iPhone (cuenta gratuita)

1. Conecta el iPhone al Mac por cable, desbloquéalo y confía en el Mac.
2. Abre `ios/BabyMonitor.xcodeproj` en Xcode, elige el iPhone arriba y pulsa
   ▶︎. Xcode crea el perfil de instalación con tu Apple ID.
3. La primera vez, en el iPhone: Ajustes › General › VPN y gestión de
   dispositivos › tu Apple ID › Confiar. Y activa el modo desarrollador si lo
   pide (Ajustes › Privacidad y seguridad).
4. La app caduca a los 7 días: repite el paso 2 en cada iPhone.

## Desarrollo

```sh
cd ios/BabyMonitorKit && swift test   # protocolo, cifrado, red local, canal por localhost
```

El simulador no tiene cámara: sirve para el espectador y las pantallas. La
prueba de verdad necesita dos dispositivos en la misma wifi.

`BabyMonitorKit` (paquete Swift) tiene todo lo que no toca la cámara ni
WebRTC; `BabyMonitor/` es la app (SwiftUI + WebRTC de
[stasel/WebRTC](https://github.com/stasel/WebRTC), licencia BSD).
