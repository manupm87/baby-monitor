import { shareUrl } from '../house'
import { joinHouse, type Link } from '../link'
import { drawQr } from '../qr'
import { h, type CameraDeps } from '../screen'
import { T, errorText, fill } from '../texts'
import { captureErrorMessage, startCapture, videoConstraints, type Facing } from './capture'
import { describeCapture, restartReason, type RestartReason } from './capturediag'
import { describeControls, frameRateReached, nightConstraints, nightDisplay } from './night'
import { CaptureWatchdog, STALL_MS, tracksAlive } from './watchdog'
import { WakeKeeper } from '../wakelock'

export const BEAT_INTERVAL_MS = 2000
export const DIM_AFTER_MS = 10000
const TICK_MS = 1000
const DIM_MOVE_MS = 60_000
// El QR se cierra solo: abierto, la pantalla no se atenúa y podría quedarse encendida toda la noche.
export const QR_CLOSE_MS = 60_000
// Si enviar el vídeo a un espectador falla, se intenta otra vez (una) pasado este tiempo.
export const SEND_RETRY_MS = 3000

const stopTracks = (s: MediaStream) => s.getTracks().forEach((t) => t.stop())
const warn = (what: string) => (err: unknown) => console.warn(what, err)
const errorName = (err: unknown): string =>
  typeof err === 'object' && err !== null && typeof (err as { name?: unknown }).name === 'string'
    ? (err as { name: string }).name
    : String(err)

export function mountCamera(root: HTMLElement, { code, go, firstRun }: CameraDeps): () => void {
  const back = h('button', { type: 'button', className: 'secondary', textContent: T['volver'] })
  back.onclick = () => go('setup')
  const status = h('p', { className: 'status' })
  const duplicate = h('p', { className: 'warn', textContent: T['cámara duplicada'], hidden: true })
  const linkError = h('p', { className: 'error', hidden: true })
  const wakeWarning = h('p', { className: 'warn', textContent: T['sin wake lock'], hidden: true })
  const preview = h('video', { defaultMuted: true, muted: true, playsInline: true, autoplay: true })
  const flip = h('button', { type: 'button', textContent: T['botón cambiar cámara'] })
  const share = h('button', { type: 'button', textContent: T['botón qr'] })
  // Modo noche también desde aquí: hasta que hay captura no hay pista a la que pedírselo.
  const nightButton = h('button', { type: 'button', textContent: T['botón noche'], disabled: true })
  const nightLabel = h('p', { className: 'night-label' })
  const nightWarn = h('p', { className: 'warn', textContent: T['noche no admitido cámara'], hidden: true })
  const qrCanvas = h('canvas', { className: 'qr' })
  const qrOverlay = h(
    'div',
    { className: 'qr-overlay', hidden: true },
    h('p', { textContent: T['qr escanear'] }),
    qrCanvas,
    h('p', { textContent: T['qr cerrar'] }),
  )
  const dimText = h('p', { className: 'dim-text' })
  const dim = h('div', { className: 'dim', hidden: true }, dimText)
  const controls = h('p', { className: 'diag' }) // qué controles ofrece esta cámara (modo noche)
  const captureLine = h('p', { className: 'diag' }) // lo que ve el vigilante de la captura (diagnóstico)
  root.append(
    back,
    status,
    duplicate,
    linkError,
    wakeWarning,
    preview,
    flip,
    share,
    nightButton,
    nightLabel,
    nightWarn,
    controls,
    captureLine,
    qrOverlay,
    dim,
  )

  let stopped = false
  const listeners = new AbortController() // los de la pantalla, hasta unmount()
  let trackListeners = new AbortController() // los de las pistas del stream actual
  const timers: ReturnType<typeof setInterval>[] = []
  let dimTimer: ReturnType<typeof setTimeout> | undefined
  let qrTimer: ReturnType<typeof setTimeout> | undefined
  const retryTimers = new Set<ReturnType<typeof setTimeout>>() // reintentos de sendStream

  let link: Link | null = null
  let watchdog: CaptureWatchdog | null = null // existe desde que hay captura
  let stream: MediaStream | null = null
  let facing: Facing = 'environment'
  let busy = true // hay un getUserMedia en curso
  let lastAttemptAt = performance.now()
  let captureError: string | null = null
  // Pistas que pueden estar en los emisores de las conexiones; replaceTrack parte de ellas.
  let sending = new Set<MediaStreamTrack>()
  const present = new Map<string, object>() // espectadores que saludaron y no se han ido
  const viewers = new Set<string>() // los que además ya reciben el vídeo
  const cameras = new Set<string>() // otras cámaras en la misma casa
  const viewerPeers = new Set<string>() // pares que saludaron como espectador: los únicos que piden el modo noche
  let nightWanted = false // lo último que se pidió (un espectador o el botón de esta pantalla)
  let nightOn = false // lo que dicen los latidos: true solo si el último intento de encenderlo salió bien
  let nightTry = 0 // para descartar respuestas de intentos ya superados
  let nightDone = 0 // el intento más nuevo que ya terminó: si es nightTry, no hay ninguno pendiente
  // Diagnóstico (solo se observa, no decide nada): reinicios automáticos de la captura y su motivo.
  let restarts = 0
  let lastReason: RestartReason | null = null
  let lastRestartError: string | null = null

  const captureDiagLine = () =>
    describeCapture({
      time: preview.currentTime,
      paused: preview.paused,
      videoReady: preview.readyState,
      tracks: stream?.getTracks() ?? [],
      watchdogOk: !!watchdog && watchdog.ok,
      restarts,
      lastReason,
      lastError: lastRestartError,
      visible: document.visibilityState === 'visible',
    })

  // Captura buena: el tiempo de la vista previa avanza y las pistas están en vivo y sin silenciar.
  // Una pista silenciada (iOS: llamada, Siri, app Cámara) la hace mala al momento, y vuelve a
  // ser buena sola cuando deja de estarlo.
  const captureOk = () => !!watchdog && watchdog.ok && !!stream && tracksAlive(stream.getTracks())

  // Botón y línea del modo noche: lo aplicado de verdad, lo mismo que llevan los latidos.
  const showNight = () => {
    const shown = nightDisplay({ wanted: nightWanted, on: nightOn, settled: nightDone === nightTry })
    nightButton.disabled = !stream
    nightButton.setAttribute('aria-pressed', String(shown.pressed))
    nightLabel.textContent = T[shown.label]
    nightWarn.hidden = !shown.warn
  }
  showNight() // antes de la captura: desactivado y el botón sin poder pulsarse

  const render = () => {
    const ok = captureOk()
    showNight()
    showWakeWarning()
    status.textContent = ok ? fill(T['cámara estado'], { n: viewers.size }) : (captureError ?? T['motivo camara-parada'])
    duplicate.hidden = cameras.size === 0
    dimText.textContent = duplicate.hidden ? status.textContent : `${status.textContent} · ${duplicate.textContent}`
    captureLine.textContent = captureDiagLine()
    dimText.textContent += `\n${captureLine.textContent}`
  }

  // Pantalla encendida.
  const keeper = new WakeKeeper({
    request: 'wakeLock' in navigator ? () => navigator.wakeLock.request('screen') : null,
    isVisible: () => document.visibilityState === 'visible',
  })
  // Aviso si no hay soporte, o si no tenemos el bloqueo con la página a la vista
  // (el navegador lo suelta en segundo plano y puede negarlo al volver).
  const showWakeWarning = () => {
    const visible = document.visibilityState === 'visible'
    wakeWarning.hidden = keeper.supported && (keeper.held || !visible)
  }
  let wakePending = false
  const acquireWake = () => {
    if (wakePending) return
    wakePending = true
    void keeper.acquire().then(() => {
      wakePending = false
      if (!stopped) showWakeWarning()
    })
  }
  acquireWake()
  document.addEventListener(
    'visibilitychange',
    () =>
      void keeper.onVisibilityChange().then(() => {
        if (!stopped) showWakeWarning()
      }),
    { signal: listeners.signal },
  )
  // Un toque es también una ocasión de pedir otra vez el wake lock si no lo tenemos.
  const retryWake = () => {
    if (keeper.supported && !keeper.held) acquireWake()
  }

  // Atenuado: tras DIM_AFTER_MS sin tocar, capa negra con el estado muy tenue.
  const moveDimText = () => {
    dimText.style.top = `${10 + Math.random() * 70}%`
    dimText.style.left = `${5 + Math.random() * 45}%`
  }
  const wake = () => {
    dim.hidden = true
    clearTimeout(dimTimer)
    if (watchdog && qrOverlay.hidden)
      dimTimer = setTimeout(() => {
        moveDimText()
        dim.hidden = false
      }, DIM_AFTER_MS)
  }
  root.addEventListener(
    'pointerdown',
    () => {
      // Con la pantalla atenuada, el toque lo atiende la capa en su `click`.
      if (!dim.hidden) return
      retryWake()
      wake()
    },
    { capture: true, signal: listeners.signal },
  )
  // La capa no se quita en pointerdown: iOS lanza el click donde acaba el toque, y si la capa
  // ya no estuviera, pulsaría el botón de debajo (p. ej. "Volver", que para la grabación).
  dim.addEventListener(
    'click',
    (e) => {
      e.preventDefault()
      e.stopPropagation()
      retryWake()
      wake()
    },
    { signal: listeners.signal },
  )

  // QR para añadir dispositivos sin dejar de grabar. Un toque lo cierra, y si no, se cierra solo a
  // los QR_CLOSE_MS (después se atenúa como siempre). La primera vez (código recién creado) se abre
  // solo en cuanto hay captura.
  const closeQr = () => {
    clearTimeout(qrTimer)
    qrOverlay.hidden = true
    wake()
  }
  const openQr = () => {
    drawQr(qrCanvas, shareUrl(location.href, code))
    qrOverlay.hidden = false
    dim.hidden = true
    clearTimeout(dimTimer)
    clearTimeout(qrTimer)
    qrTimer = setTimeout(closeQr, QR_CLOSE_MS)
  }
  share.onclick = openQr
  qrOverlay.onclick = closeQr

  // Modo noche (experimental) sobre la pista de vídeo actual. Si el navegador no puede, se queda
  // apagado y la captura sigue como estaba. Los latidos dicen `night` solo si la pista va de verdad
  // a los fps pedidos.
  const tryNight = async (attempt: number) => {
    // Ya hay un intento más nuevo (otra petición o una pista nueva): este no hace nada.
    if (stopped || attempt !== nightTry) return
    const track = stream?.getVideoTracks()[0]
    if (!track || typeof track.applyConstraints !== 'function') {
      nightOn = false // esta pista no puede: los latidos no deben decir que sí
      return
    }
    const on = nightWanted
    try {
      const caps = typeof track.getCapabilities === 'function' ? track.getCapabilities() : undefined
      const wanted = nightConstraints(caps, on)
      // applyConstraints sustituye todas las restricciones: se repiten las de la captura.
      const base: MediaTrackConstraints = { ...videoConstraints(facing), frameRate: wanted.frameRate }
      // Primero los fps solos: Chrome ignora frameRate si van en la misma llamada que la exposición.
      await track.applyConstraints(base)
      // La exposición es un extra: si falla, se avisa en la consola y los fps ya puestos siguen.
      if (wanted.advanced)
        await track.applyConstraints({ ...base, advanced: wanted.advanced }).catch(warn('No se pudo ajustar la exposición'))
      if (stopped || attempt !== nightTry) return
      const settings = typeof track.getSettings === 'function' ? track.getSettings() : {}
      if (frameRateReached(settings, wanted)) nightOn = on
      else {
        nightOn = false
        console.warn('La cámara no aplicó los fps del modo noche', settings.frameRate, wanted.frameRate)
      }
    } catch (err) {
      if (!stopped && attempt === nightTry) nightOn = false
      console.warn('No se pudo aplicar el modo noche', err)
    }
  }
  // Los intentos van de uno en uno: dos applyConstraints a la vez podrían acabar en otro orden.
  // `nightOn` no cambia mientras se aplica: lo cambia el resultado (tryNight). Así, volver a aplicar lo
  // mismo (reinicio de la captura, cambio de cámara, una petición repetida) no hace parpadear los latidos.
  let nightChain = Promise.resolve()
  const applyNight = () => {
    const attempt = ++nightTry
    nightChain = nightChain
      .then(() => tryNight(attempt))
      .finally(() => {
        nightDone = Math.max(nightDone, attempt)
        if (!stopped) showNight()
      })
    showNight()
  }
  // Pide lo contrario de lo aplicado ahora, como el botón del espectador: gana la última pulsación.
  nightButton.onclick = () => {
    if (!stream) return
    nightWanted = !nightOn
    applyNight()
  }

  const useStream = (s: MediaStream) => {
    stream = s
    preview.srcObject = s
    preview.play().catch(() => {}) // autoplay ya lo intenta; esto cubre el cambio de srcObject
    trackListeners.abort()
    trackListeners = new AbortController()
    for (const track of s.getTracks()) {
      const signal = trackListeners.signal
      track.addEventListener('ended', () => watchdog?.trackEnded(), { signal })
      track.addEventListener('mute', render, { signal })
      track.addEventListener('unmute', render, { signal })
    }
    const video = s.getVideoTracks()[0]
    controls.textContent = describeControls(video && typeof video.getCapabilities === 'function' ? video.getCapabilities() : undefined)
    // Una pista nueva (reinicio o "Cambiar cámara") empieza sin modo noche: se vuelve a aplicar si se
    // quiere, y mientras tanto los latidos siguen diciendo lo que se quiere (sin parpadeo); si no se
    // quiere, ya está apagado.
    nightTry++
    if (nightWanted) applyNight()
    else {
      nightOn = false
      nightDone = nightTry // no queda nada por intentar
      showNight()
    }
  }

  // Pasa a `fresh` todas las pistas que se estén enviando. true si todas se cambiaron.
  const replaceAll = async (room: Link, fresh: MediaStream): Promise<boolean> => {
    const old = [...sending]
    const done = await Promise.all(
      old.map((track) => {
        const next = fresh.getTracks().find((t) => t.kind === track.kind)
        if (!next) return false
        return room.replaceTrack(track, next).then(
          () => true,
          (err: unknown) => {
            console.warn('No se pudo cambiar la pista enviada', err)
            return false
          },
        )
      }),
    )
    sending = new Set([...fresh.getTracks(), ...old.filter((_, i) => !done[i])])
    return done.every(Boolean)
  }

  // Nuevo getUserMedia (cámara parada o cambio de cámara).
  // `auto`: reinicio del vigilante (no "Cambiar cámara"); solo sirve para el diagnóstico.
  const recapture = (next: Facing, auto = false) => {
    const room = link
    const dog = watchdog
    if (!room || !dog) return
    busy = true
    lastAttemptAt = performance.now()
    // iOS solo deja una captura a la vez: soltamos la anterior antes de pedir otra.
    if (stream) stopTracks(stream)
    startCapture(next)
      .then(
        async (fresh) => {
          if (stopped) return stopTracks(fresh)
          if (auto) lastRestartError = null
          facing = next
          captureError = null
          useStream(fresh)
          const replaced = await replaceAll(room, fresh)
          if (stopped) return
          // Si algún espectador sigue con la pista vieja, la captura no cuenta como buena.
          if (replaced) dog.restarted()
          else dog.trackEnded()
        },
        (err: unknown) => {
          if (stopped) return
          if (auto) lastRestartError = errorName(err)
          captureError = captureErrorMessage(err)
          dog.trackEnded()
        },
      )
      .finally(() => {
        busy = false
        if (!stopped) render()
      })
  }
  flip.onclick = () => {
    if (!busy) recapture(facing === 'environment' ? 'user' : 'environment')
  }

  const tick = () => {
    if (!watchdog) return
    const tracks = stream?.getTracks() ?? []
    // Una pista terminada sin evento también es parada. Mientras se reinicia, las viejas
    // están paradas a propósito: el resultado lo decide recapture().
    if (!busy && tracks.some((t) => t.readyState === 'ended')) watchdog.trackEnded()
    // Con una pista silenciada no se cuenta el avance: si dura, el reinicio llega a los STALL_MS.
    else if (tracksAlive(tracks)) watchdog.frame(preview.currentTime)
    // En segundo plano Safari no deja capturar: se reintenta al volver a primer plano.
    const visible = document.visibilityState === 'visible'
    if (!watchdog.ok && !busy && visible && performance.now() - lastAttemptAt >= STALL_MS) {
      // Diagnóstico: el motivo, con las pistas tal como están antes de que recapture() las pare.
      restarts++
      lastReason = restartReason(tracks)
      console.info(captureDiagLine())
      recapture(facing, true)
    }
    render()
  }

  const start = (captured: MediaStream) => {
    busy = false
    watchdog = new CaptureWatchdog(() => performance.now())
    useStream(captured)
    sending = new Set(captured.getTracks())
    render()
    wake()
    if (firstRun) openQr()
    const room = (link = joinHouse(code, 'camera'))
    // Envía el vídeo a un espectador. Si falla, se reintenta una vez a los SEND_RETRY_MS si el
    // espectador sigue y la pantalla también (y un saludo posterior siempre puede volver a intentarlo).
    const sendTo = (peerId: string, retry: boolean) => {
      // Un saludo repetido de quien ya recibe (o está recibiendo) el vídeo no lo vuelve a enviar.
      if (stopped || present.has(peerId) || !stream) return
      const visit = {}
      present.set(peerId, visit)
      // Siempre el stream actual: tras reiniciar la captura, el que llega recibe el nuevo.
      room.sendStream(stream, peerId).then(
        () => {
          // Si se fue mientras tanto, o la pantalla ya no está, no cuenta.
          if (stopped || present.get(peerId) !== visit) return
          viewers.add(peerId)
          // Un espectador recibe el vídeo: un error anterior del enlace ya no vale.
          linkError.textContent = ''
          linkError.hidden = true
          render()
        },
        (err: unknown) => {
          // Que un saludo posterior lo pueda volver a intentar.
          if (present.get(peerId) === visit) present.delete(peerId)
          console.warn('No se pudo enviar el vídeo al espectador', peerId, err)
          if (!retry || stopped) return
          const timer = setTimeout(() => {
            retryTimers.delete(timer)
            if (viewerPeers.has(peerId)) sendTo(peerId, false)
          }, SEND_RETRY_MS)
          retryTimers.add(timer)
        },
      )
    }
    room.onPeer((peerId, role) => {
      if (role === 'camera') {
        cameras.add(peerId)
        render()
        return
      }
      viewerPeers.add(peerId)
      sendTo(peerId, true)
    })
    room.onPeerGone((peerId) => {
      present.delete(peerId)
      viewers.delete(peerId)
      cameras.delete(peerId)
      viewerPeers.delete(peerId)
      render()
    })
    room.onNight((on, peerId) => {
      if (stopped || !viewerPeers.has(peerId)) return
      nightWanted = on
      applyNight()
    })
    room.onError((err) => {
      linkError.textContent = errorText(err)
      linkError.hidden = false
    })
    timers.push(
      setInterval(tick, TICK_MS),
      setInterval(() => room.sendBeat({ captureOk: captureOk(), viewers: viewers.size, night: nightOn }), BEAT_INTERVAL_MS),
      setInterval(moveDimText, DIM_MOVE_MS),
    )
  }

  startCapture(facing).then(
    (captured) => {
      if (stopped) stopTracks(captured)
      else start(captured)
    },
    (err: unknown) => {
      if (!stopped) status.textContent = captureErrorMessage(err)
    },
  )

  return () => {
    stopped = true
    listeners.abort()
    trackListeners.abort()
    timers.forEach(clearInterval)
    clearTimeout(dimTimer)
    clearTimeout(qrTimer)
    retryTimers.forEach(clearTimeout)
    if (stream) stopTracks(stream)
    link?.leave().catch((err: unknown) => console.warn('No se pudo salir de la sala', err))
    void keeper.release()
    preview.srcObject = null
    root.replaceChildren()
  }
}
