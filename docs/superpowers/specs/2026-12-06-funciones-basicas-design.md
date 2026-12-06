# Fotos, vídeos, hablar y nanas: diseño

Fecha: 2026-12-06. Decidido con Manu en conversación.

## Qué

Desde el espectador, sin pantallas nuevas:

- **Foto** y **Vídeo** de lo que llega de la cámara (imagen y sonido), a la app
  Fotos del espectador.
- **Hablar**: mantener pulsado, como un walkie. Mientras hablas, tu móvil
  calla el sonido del bebé (y medio segundo después), para que no se acople.
- **Nana**: suena en el móvil de la cámara. Tres nanas de dominio público con
  sonido de caja de música, generadas por la app (Brahms, Estrellita y Au clair
  de la lune), y ruido blanco suave. Se paran solas a los 30 min.

## Pantalla

El espectador en directo tiene una sola fila abajo:
`Noche · Nana · (Hablar) · Foto · Vídeo`. Hablar es el botón grande del
centro y vibra al pulsar y al soltar. Nana abre sobre la fila un selector que
se desliza como los modos de la app Cámara (Apagado, Brahms, Estrellita, Luna,
Ruido): la del centro es la elegida y se pide al quedarse quieto. Sin imagen (cámara en
segundo plano), Foto y Vídeo se apagan; Nana y Hablar siguen. Grabando, Vídeo
se pone rojo con el tiempo. Los avisos ("Foto guardada") salen un momento
sobre la fila.

La cámara enseña lo que suena (`♪ Brahms`); tocarlo lo para.

## Cómo

- **Protocolo** (sigue siendo v1, solo añade): mensaje `nana` del espectador
  (`id`, sin `id` = parar) y campo `nana` en el `latido`. El audio de la
  cámara pasa a `sendrecv`: el espectador puede enviar su voz por el mismo
  WebRTC. `docs/protocolo.md` lo fija.
- **Hablar**: el sonido del espectador (`ViewerAudioDevice`) abre el micrófono
  solo mientras se pulsa, con su propio AVAudioEngine, y entrega la voz a
  WebRTC. El permiso de micrófono se pide la primera vez que se pulsa. La
  sesión de audio del espectador pasa a "grabar y reproducir" por el altavoz:
  el punto naranja solo sale mientras hablas.
- **Foto**: el último fotograma decodificado, girado como llega, en HEIC/JPEG.
- **Vídeo**: AVAssetWriter con los fotogramas que llegan y el sonido que
  reproduce el espectador (antes de silenciarlo para hablar). Se para solo si
  se corta la señal o la app va a segundo plano.
- **Nanas**: síntesis de caja de música (parciales con caída exponencial) en
  memoria, en bucle con AVAudioPlayer en la sesión de audio de WebRTC.

## Fuera

Fotos o vídeos guardados en la cámara, audios propios, temporizador
configurable, volumen de las nanas desde el espectador.
