# Fase 0: resultados de las pruebas en dos iPhones

Todavía no se ha probado nada en un dispositivo: la app de pruebas (`ios/Pruebas`) solo se ha
compilado en CI, sin firmar.

## 1. Encontrarse y conectar

Aviso de red local, tiempos, candidatos, permiso denegado, pista de dirección, wifi difícil.

### Respuesta

Pendiente.

### Cómo se comprobó

Pendiente.

### Sin comprobar

Pendiente.

## 2. Modo noche

Tabla de los 7 casos, valores elegidos para la app, lentes, refuerzo de poca luz por modelo.

**¿Mejor que la web? Sí / No:** pendiente.

### Respuesta

Pendiente.

### Cómo se comprobó

Pendiente.

### Sin comprobar

Pendiente.

## 3. Cámara bloqueada

Sonido, reconexión, vuelta del vídeo.

**¿Existe "Solo sonido"? Sí / No:** pendiente.

### Respuesta

Pendiente.

### Cómo se comprobó

Pendiente.

### Sin comprobar

Pendiente. Además: la cámara usa la sesión de sonido `.playAndRecord` en modo `.videoChat`, con
procesado de voz (cancelación de eco, supresión de ruido, control de ganancia), que puede apagar el
llanto; y con `.allowBluetooth` unos auriculares Bluetooth conectados a la cámara se quedarían con
el micrófono.

## 4. Espectador bloqueado

Micrófono, altavoz, 30 minutos, alarma, reconexión, llamada.

**Configuración de sonido que funciona:** pendiente.

### Respuesta

Pendiente.

### Cómo se comprobó

Pendiente.

### Sin comprobar

Pendiente. Además: la cámara usa la sesión de sonido `.playAndRecord` en modo `.videoChat`, con
procesado de voz (cancelación de eco, supresión de ruido, control de ganancia), que puede apagar el
llanto; y con `.allowBluetooth` unos auriculares Bluetooth conectados a la cámara se quedarían con
el micrófono.

## 5. Noche entera

Calor, batería, cortes.

**¿Hace falta bajar espectadores o resolución en algún modelo?** Pendiente.

### Respuesta

Pendiente.

### Cómo se comprobó

Pendiente.

### Sin comprobar

Pendiente.

## 6. Paquete WebRTC y tamaño de la app

### Respuesta

Paquete `https://github.com/stasel/WebRTC.git`, fijado con `exact:` a la etiqueta `158.0.0`
(la más reciente el 2026-12-04; libwebrtc M158). Tamaño de la app instalada: pendiente.

### Cómo se comprobó

La versión, con `git ls-remote --tags` sobre el repositorio del paquete. El tamaño: pendiente.

### Sin comprobar

El tamaño de la app instalada en un iPhone.
