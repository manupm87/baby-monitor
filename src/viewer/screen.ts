import { WakeKeeper } from '../camera/wakelock'
import { describeRoute } from '../diag'
import { joinHouse, type Link } from '../link'
import { h, type Screen } from '../screen'
import { T, errorText, fill } from '../texts'
import { createAlarm, type Alarm } from './alarm'
import { createComforts } from './comforts'
import { SignalMonitor, type SignalState } from './monitor'

const DIAG_EVERY_MS = 3000
const TICK_MS = 1000
const SESSION_ACTIONS = ['play', 'pause'] as const

// La conexión por la que llega `stream` (puede haber otros espectadores conectados), o ninguna.
function connectionFor(link: Link, stream: MediaStream): RTCPeerConnection | undefined {
  const tracks = stream.getTracks()
  return link.connections().find((pc) => pc.getReceivers().some((r) => tracks.includes(r.track)))
}

const warn = (what: string) => (err: unknown) => console.warn(what, err)

export const mountViewer: Screen = (root, { code, go }) => {
  const back = h('button', { type: 'button', className: 'secondary', textContent: T['volver'] })
  const tap = h('button', { type: 'button', textContent: T['ver inicio'] })
  const silence = h('button', { type: 'button', textContent: T['botón alarma'] })
  const lostReason = h('p', { className: 'lost-reason' })
  const lost = h('div', { className: 'lost', hidden: true }, h('p', { className: 'lost-title', textContent: T['ver sin señal'] }), lostReason, silence)
  const status = h('p', { className: 'status' })
  const longSearch = h('p', { className: 'warn', textContent: T['búsqueda larga'], hidden: true })
  const linkError = h('p', { className: 'error', hidden: true })
  // La imagen va sin sonido; el sonido sale por un <audio> aparte con el mismo stream, que iOS deja
  // seguir con la pantalla bloqueada. Solo suena después de un toque.
  const video = h('video', { defaultMuted: true, muted: true, playsInline: true, autoplay: true })
  const audio = h('audio', { autoplay: true })
  audio.setAttribute('playsinline', '')
  const comforts = createComforts(video, (on) => link?.sendNight(on), () => performance.now())
  comforts.el.hidden = true
  const diag = h('p', { className: 'diag' })
  root.append(back, tap, lost, status, longSearch, linkError, video, audio, comforts.el, diag)
  back.onclick = () => go('setup')

  let stopped = false
  const listeners = new AbortController()
  const timers: ReturnType<typeof setInterval>[] = []
  let link: Link | null = null
  let monitor: SignalMonitor | null = null // desde el primer toque
  // Todos los streams recibidos, por par: el de la cámara puede llegar antes que su saludo.
  const streams = new Map<string, MediaStream>()
  let shown: MediaStream | null = null // el que está en el <video> y el <audio>: siempre el de la cámara elegida
  let playing = false // play() del <audio> con `shown` resuelto
  let blocked = false // play() del <audio> con `shown` rechazado: hace falta un toque
  let ctx: AudioContext | null = null
  let alarm: Alarm | null = null
  let silenced = false // solo este episodio de "sin señal"

  // "En directo" solo cuando de verdad se oye; si el navegador lo impide (iOS sin toque), vuelve el
  // botón para que un toque lo reintente. Una respuesta tardía (tras desmontar o con otro stream ya
  // puesto) no toca la pantalla. El vídeo va sin sonido: su play() no decide nada (si se interrumpe
  // por un cambio de stream, el siguiente lo vuelve a intentar).
  const playStream = (p: MediaStream) => {
    audio.play().then(
      () => {
        if (stopped || shown !== p) return
        playing = true
        blocked = false
        render()
      },
      () => {
        if (stopped || shown !== p) return
        playing = false
        blocked = true
        render()
      },
    )
    video.play().catch(() => {})
  }

  const updateDiag = async () => {
    const s = shown
    const pc = link && s ? connectionFor(link, s) : undefined
    const route = pc ? await describeRoute(pc) : null
    if (stopped || s !== shown) return // la cámara cambió mientras tanto
    // "solo red local" solo si se ve; si el navegador oculta las direcciones, "sin comprobar".
    const key = route?.lanOnly === true ? 'diag lan' : route?.lanOnly === false ? 'diag no lan' : 'diag sin comprobar'
    diag.textContent = route ? fill(T[key], { local: route.local, remote: route.remote }) : ''
    diag.classList.toggle('bad', route?.lanOnly === false)
  }

  const render = () => {
    const m = monitor
    if (!m) return
    const want = (m.cameraId !== null && streams.get(m.cameraId)) || null
    if (want !== shown) {
      shown = want
      playing = blocked = false
      video.srcObject = want
      audio.srcObject = want
      if (want) playStream(want)
      else {
        diag.textContent = ''
        diag.classList.remove('bad')
      }
    }
    // Se mide solo con el <audio> sonando: en Chrome, una fuente creada al llegar el stream remoto,
    // antes de reproducirlo, se queda en silencio para siempre.
    comforts.listen(ctx, playing ? shown : null)
    comforts.el.hidden = !shown
    comforts.render()
    const state = m.state
    root.classList.toggle('no-signal', state === 'sin-senal')
    lost.hidden = state !== 'sin-senal'
    lostReason.textContent = m.reason ? T[`motivo ${m.reason}`] : ''
    silence.hidden = silenced
    tap.hidden = !(shown && blocked)
    const sounding = playing && !audio.paused // se oye de verdad, no solo resolvió play() alguna vez
    status.textContent =
      state === 'buscando' || (state === 'en-directo' && !sounding && !blocked)
        ? T['ver buscando']
        : state === 'en-directo' && sounding
          ? T['ver directo']
          : ''
    longSearch.hidden = !(state === 'buscando' && m.searchingTooLong)
    // Un error del enlace solo importa mientras no hay directo.
    linkError.hidden = !linkError.textContent || state === 'en-directo'
  }

  // Se mira el estado en cada ocasión que la página tiene de ejecutarse: con el iPhone bloqueado,
  // los temporizadores van frenados, pero los eventos del enlace pueden seguir llegando.
  const update = () => {
    if (stopped || !monitor) return
    monitor.tick()
    render()
  }

  // Se llama dentro de monitor.tick(), antes de render(): el aviso rojo sale aunque el sonido falle.
  let last: SignalState = 'buscando'
  const onSignal = (state: SignalState) => {
    if (state === 'sin-senal' && last !== 'sin-senal') {
      silenced = false
      try {
        alarm?.start()
      } catch (err) {
        console.warn('No se pudo hacer sonar la alarma', err)
      }
    } else if (state === 'en-directo') {
      silenced = false
      alarm?.stop()
      // De vuelta en directo, un error de antes ya no vale (ni debe volver a salir en otra pérdida).
      linkError.textContent = ''
    }
    last = state
  }

  // Dentro de un toque: crea o reanuda el audio de la alarma (iOS solo lo deja sonar así).
  const unlockAudio = () => {
    try {
      // Safari: que el silenciador del iPhone no calle la alarma (si el navegador lo permite).
      const session = (navigator as { audioSession?: { type: string } }).audioSession
      if (session) session.type = 'playback'
      if (!ctx) {
        ctx = new AudioContext()
        alarm = createAlarm(ctx)
      }
      ctx.resume().catch(warn('No se pudo reanudar el audio'))
      // Un sonido vacío dentro del toque termina de desbloquear el audio en iOS.
      const blip = ctx.createBufferSource()
      blip.buffer = ctx.createBuffer(1, 1, ctx.sampleRate)
      blip.connect(ctx.destination)
      blip.onended = () => blip.disconnect()
      blip.start()
    } catch (err) {
      // Sin audio no hay pitidos ni barra de ruido, pero el aviso en pantalla sigue funcionando.
      console.warn('No se pudo preparar el audio de la alarma', err)
    }
  }

  const join = () => {
    const m = (monitor = new SignalMonitor(() => performance.now()))
    m.onChange(onSignal)
    const room = (link = joinHouse(code, 'viewer'))
    room.onPeer((peerId, role) => {
      if (stopped) return
      if (role === 'camera') m.cameraJoined(peerId)
      update()
    })
    room.onPeerGone((peerId) => {
      if (stopped) return
      streams.delete(peerId)
      m.peerLeft(peerId)
      update()
    })
    room.onStream((incoming, peerId) => {
      if (stopped) return
      streams.set(peerId, incoming)
      // Si no es de la cámara elegida, no se muestra (render() solo pone el de la elegida).
      m.streamArrived(peerId)
      update()
    })
    room.onBeat((beat, peerId) => {
      if (stopped) return
      m.beat(peerId, beat)
      if (peerId === m.cameraId) comforts.nightBeat(beat.night)
      update()
    })
    room.onError((err) => {
      if (stopped) return
      linkError.textContent = errorText(err)
      render()
    })
    timers.push(
      setInterval(update, TICK_MS),
      setInterval(() => void updateDiag(), DIAG_EVERY_MS),
    )
    render()
  }

  // Pantalla encendida mientras se ve (el navegador la suelta en segundo plano; se pide al volver).
  const keeper = new WakeKeeper({
    request: 'wakeLock' in navigator ? () => navigator.wakeLock.request('screen') : null,
    isVisible: () => document.visibilityState === 'visible',
  })
  void keeper.acquire()

  // Pantalla de bloqueo: título, y sus botones de reproducir y pausar vuelven a poner el sonido
  // (pausar al bebé por accidente desde ahí no tiene sentido).
  const session = 'mediaSession' in navigator ? navigator.mediaSession : null
  const resume = () => {
    if (!stopped && shown) playStream(shown)
  }
  if (session) {
    try {
      if (typeof MediaMetadata === 'function') session.metadata = new MediaMetadata({ title: T['título'] })
    } catch (err) {
      console.warn('No se pudo poner el título en la pantalla de bloqueo', err)
    }
    for (const action of SESSION_ACTIONS) {
      try {
        session.setActionHandler(action, resume)
      } catch {
        // acción no admitida en este navegador
      }
    }
  }

  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.visibilityState === 'visible') {
        if (shown) {
          blocked = false // que "Toca para ver" no salga mientras se decide el reintento
          playStream(shown)
        }
        if (alarm?.sounding && ctx?.state !== 'running') ctx?.resume().catch(warn('No se pudo reanudar el audio'))
      }
      void keeper.onVisibilityChange()
      update()
    },
    { signal: listeners.signal },
  )

  // El sistema puede pausar el audio (llamada, Siri, otra app con el audio): entonces no se oye al bebé
  // y no puede decir "En directo". Las pausas propias no cuentan: al quitar el stream `shown` es null,
  // y al cambiarlo o reintentar, play() ya ha quitado la pausa cuando llega este evento.
  audio.addEventListener(
    'pause',
    () => {
      if (stopped || !shown || !audio.paused) return
      playing = false
      // En segundo plano no se pide toque: al volver, visibilitychange reintenta play() y el botón
      // solo sale si ese reintento falla.
      if (document.visibilityState === 'visible') blocked = true
      render()
    },
    { signal: listeners.signal },
  )

  silence.onclick = () => {
    silenced = true
    alarm?.stop()
    render()
  }

  tap.onclick = () => {
    tap.hidden = true
    unlockAudio()
    if (keeper.supported && !keeper.held) void keeper.acquire()
    blocked = false // que el próximo render() no vuelva a enseñar el botón mientras play() decide
    if (shown) return playStream(shown) // ya llegó el vídeo: reintentar play(), sin volver a entrar en la sala
    if (link) return
    // Llamar a play() dentro del toque desbloquea el sonido de este <audio> en iOS.
    audio.play().catch(() => {})
    join()
  }

  return () => {
    stopped = true
    listeners.abort()
    timers.forEach(clearInterval)
    comforts.dispose()
    alarm?.stop()
    ctx?.close().catch(warn('No se pudo cerrar el audio'))
    link?.leave().catch(warn('No se pudo salir de la sala'))
    void keeper.release()
    if (session) {
      for (const action of SESSION_ACTIONS) {
        try {
          session.setActionHandler(action, null)
        } catch {
          // acción no admitida en este navegador
        }
      }
      session.metadata = null
    }
    video.srcObject = null
    audio.srcObject = null
    root.classList.remove('no-signal')
    root.replaceChildren()
  }
}
