# App nativa de iOS

La misma idea que la web, sin internet: la cámara se anuncia por Bonjour en la
wifi de casa, el saludo va cifrado con la clave del QR y el vídeo y el sonido
viajan por WebRTC directamente entre los dispositivos. No habla con la web.
Diseño: `docs/superpowers/specs/2026-12-05-app-nativa-design.md`. Protocolo
(el contrato con la futura app de Android): `docs/protocolo.md`.

## Estado

Primera prueba: cámara → espectador con vídeo, sonido, QR, latidos, "Sin
señal" en pantalla y reconexión sola. Aún no hay alarma sonora, barras de
sonido, modo noche, brillo ni aviso de caducidad. Falta probarla en dos
iPhones de verdad.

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
