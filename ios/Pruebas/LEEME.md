# App de pruebas de la fase 0

App de iPhone de usar y tirar. Solo sirve para contestar las cinco preguntas de la fase 0 con dos
iPhones reales: encontrarse y conectar en la wifi, modo noche con exposición manual, qué sigue
funcionando con la pantalla bloqueada (en la cámara y en el espectador) y una noche entera de calor
y batería. No tiene pruebas automáticas ni interfaz cuidada, y se borra cuando empiece la app de
verdad. Todo lo que pasa se apunta en `Documents/registro.txt` (botón "Compartir registro").

Plan: `docs/superpowers/plans/2026-12-04-apps-nativas-fase0-y-nucleo.md` (Parte 1). Resultados: `docs/superpowers/specs/2026-12-04-fase0-resultados.md`.

En CI (`.github/workflows/ios.yml`) solo se compila, sin firmar. Para cambiar de papel (cámara o
espectador) se cierra la app del todo y se vuelve a abrir.

## En el Mac

Herramientas:

```sh
xcodebuild -version
swift --version
xcodegen --version   # si falta: brew install xcodegen
```

Firma: copiar el ejemplo y poner el equipo de Apple y un prefijo propio (este archivo no se sube):

```sh
cd ios/Pruebas
cp Local.xcconfig.ejemplo Local.xcconfig
# editar Local.xcconfig: DEVELOPMENT_TEAM = <equipo>, BUNDLE_PREFIX = <prefijo>
```

Generar el proyecto y compilar:

```sh
cd ios/Pruebas
xcodegen
xcodebuild -scheme Pruebas -destination 'generic/platform=iOS' -derivedDataPath .build -allowProvisioningUpdates build
```

Ver los iPhones e instalar en cada uno:

```sh
xcrun devicectl list devices
xcrun devicectl device install app --device <id> .build/Build/Products/Debug-iphoneos/Pruebas.app
```

Si la sintaxis de `devicectl` ha cambiado: `xcrun devicectl help`.

## Durante las pruebas

- La cámara escucha en el puerto TCP 48612 (si está ocupado, en otro que enseña en pantalla). La
  dirección para escribir a mano en el espectador sale en la pantalla de la cámara.
- Prueba 1: leer solo las líneas `[espectador N]` (cámara) y `[cámara]` (espectador); las que
  empiezan por `[micrófono]` son del par interno del micrófono y no cuentan.
- Prueba 3.2: hacerla dos veces, con "Micrófono abierto sin espectadores" encendido y apagado.
- Si la app se cierra con la pantalla de la cámara en negro, el brillo se queda a 0: subirlo desde
  el Centro de control.
- Antes de pegar trozos del registro en el documento de resultados (que es público), quitar el
  nombre del iPhone, los nombres `.local` y el nombre de la wifi si aparecen.
