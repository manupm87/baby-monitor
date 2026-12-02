import { WakeKeeper } from '../wakelock'
import { describeRoute } from '../diag'
import { joinHouse, type Link } from '../link'
import { h, type Screen } from '../screen'
import { T, errorText, fill } from '../texts'
import { createAlarm, type Alarm } from './alarm'
import { createComforts } from './comforts'
import { SignalMonitor, type SignalState } from './monitor'
import { AlarmLatch, AudioWatch, liveStatus } from './status'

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
  const searchInfo = h('p', { className: 'warn', hidden: true }) // la cámara está pero no graba (sin alarma)
  const linkError = h('p', { className: 'error', hidden: true })
  // La imagen va sin sonido; el sonido sale por un <audio> aparte con el mismo stream, que iOS deja
  // seguir con la pantalla bloqueada. Solo suena después de un toque.
  const video = h('video', { defaultMuted: true, muted: true, playsInline: true, autoplay: true })
  const audio = h('audio', { autoplay: true })
  audio.setAttribute('playsinline', '')
  const comforts = createComforts(video, (on) => link?.sendNight(on), () => performance.now())
  comforts.el.hidden = true
  const diag = h('p', { className: 'diag' })
  root.append(back, tap, lost, status, longSearch, searchInfo, linkError, video, audio, comforts.el, diag)
  back.onclick = () => go('setup')

  let stopped = false
  const listeners = new AbortController()
  const timers: ReturnType<typeof setInterval>[] = []
  let link: Link | null = null
  let monitor: SignalMonitor | null = null // desde el primer toque
  // Todos los streams recibidos, por par: el de la cámara puede llegar antes que su saludo.
  const streams = new Map<string, MediaStream>()
  let shown: MediaStream | null = null // el que está en el <video> y el <audio>: siempre el de la cámara elegida
  let started = false // play() del <audio> con `shown` resolvió alguna vez (una pausa después es del sistema)
  let blocked = false // play() del <audio> con `shown` rechazado: hace falta un toque
  // Se oye ahora: solo tras un play() resuelto o el evento `playing` (y sin pausa en ese momento); deja de
  // oírse con cualquier `pause` y al cambiar de stream. No sale de `audio.paused`: play() lo pone a
  // false al momento aunque luego no suene.
  let audible = false
  const watch = new AudioWatch(() => performance.now()) // cuánto lleva sin oírse
  let ctx: AudioContext | null = null
  let alarm: Alarm | null = null
  const latch = new AlarmLatch() // suena por cada motivo rojo nuevo hasta que se silencia
  let nightCamera: string | null = null // la cámara a la que se refiere el modo noche que se enseña

  // "En directo" solo cuando de verdad se oye; si el navegador lo impide (iOS sin toque), vuelve el
  // botón para que un toque lo reintente. Una respuesta tardía (tras desmontar o con otro stream ya
  // puesto) no toca la pantalla. El vídeo va sin sonido: su play() no decide nada (si se interrumpe
  // por un cambio de stream, el siguiente lo vuelve a intentar).
  const playStream = (p: MediaStream) => {
    audio.play().then(
      () => {
        if (stopped || shown !== p) return
        started = true
        if (!audio.paused) setAudible(true)
        render()
      },
      () => {
        if (stopped || shown !== p) return
        blocked = true
        render()
      },
    )
    video.play().catch(() => {})
  }

  const setAudible = (on: boolean) => {
    audible = on
    watch.audible(on)
    if (on) blocked = false // se oye: un rechazo de otro play() ya no pide toque
  }

  // La alarma suena mientras haya aviso rojo, salvo que se haya silenciado su motivo; un motivo nuevo
  // vuelve a sonar. start() no hace nada si ya suena, e intenta reanudar el audio si el sistema lo
  // interrumpió (puede que no se deje: el aviso en pantalla sale igual).
  const setAlarm = (reason: string | null) => {
    if (!latch.update(reason)) return alarm?.stop()
    try {
      alarm?.start()
    } catch (err) {
      console.warn('No se pudo hacer sonar la alarma', err)
    }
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
    if (m.cameraId !== nightCamera) {
      // Otra cámara (o ninguna): su modo noche lo dirán sus latidos, no los de la anterior.
      nightCamera = m.cameraId
      comforts.resetNight()
    }
    const want = (m.cameraId !== null && streams.get(m.cameraId)) || null
    if (want !== shown) {
      shown = want
      started = blocked = false
      audible = false
      watch.reset() // un stream nuevo empieza sin oírse
      video.srcObject = want
      audio.srcObject = want
      if (want) playStream(want)
      else {
        diag.textContent = ''
        diag.classList.remove('bad')
      }
    }
    const sounding = !!shown && audible
    // Se mide solo con el <audio> sonando: en Chrome, una fuente creada al llegar el stream remoto,
    // antes de reproducirlo, se queda en silencio para siempre.
    comforts.listen(ctx, sounding ? shown : null)
    comforts.el.hidden = !shown
    comforts.render()
    const view = liveStatus({
      state: m.state,
      reason: m.reason,
      hasStream: !!shown,
      started,
      audible: sounding,
      silentMs: watch.silentMs(),
      needsTap: blocked,
      searchingTooLong: m.searchingTooLong,
      cameraStopped: m.cameraStopped,
    })
    setAlarm(view.alarm ? (view.reason ?? T['ver sin señal']) : null)
    root.classList.toggle('no-signal', view.lost)
    lost.hidden = !view.lost
    lostReason.textContent = view.reason ?? ''
    silence.hidden = latch.silenced
    tap.hidden = !view.tap
    status.textContent = view.status
    longSearch.hidden = !view.longSearch
    searchInfo.textContent = view.info ?? ''
    searchInfo.hidden = view.info === null
    // Un error del enlace solo importa mientras no hay directo.
    linkError.hidden = !linkError.textContent || m.state === 'en-directo'
  }

  // Se mira el estado en cada ocasión que la página tiene de ejecutarse: con el iPhone bloqueado,
  // los temporizadores van frenados, pero los eventos del enlace pueden seguir llegando.
  const update = () => {
    if (stopped || !monitor) return
    monitor.tick()
    render()
  }

  // Cada segundo, también en segundo plano: si el sistema paró el sonido (llamada, otra app, Siri)
  // después de haber sonado, se vuelve a pedir play() (ya hubo un toque en este <audio>). La imagen va
  // sin sonido y vuelve sin toque. Con la alarma sonando, se intenta reanudar su audio.
  const keepPlaying = () => {
    if (stopped || !shown) return
    if (started && !audible) playStream(shown)
    else if (video.paused) video.play().catch(() => {})
    if (alarm?.sounding && ctx && ctx.state !== 'running') ctx.resume().catch(warn('No se pudo reanudar el audio'))
  }

  // De vuelta en directo, un error de antes del enlace ya no vale (ni debe volver a salir en otra pérdida).
  const onSignal = (state: SignalState) => {
    if (state === 'en-directo') linkError.textContent = ''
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
      setInterval(() => {
        keepPlaying()
        update()
      }, TICK_MS),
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
  // y no puede decir "En directo". keepPlaying() lo reintenta cada segundo; si el reintento se rechaza,
  // sale "Toca para ver"; a los AUDIO_LOST_MS sin sonido, pantalla roja y alarma (liveStatus).
  // Nuestro código nunca pausa: al quitar o cambiar el stream, `started` vuelve a false.
  audio.addEventListener(
    'pause',
    () => {
      if (stopped || !shown) return
      setAudible(false)
      render()
    },
    { signal: listeners.signal },
  )
  audio.addEventListener(
    'playing',
    () => {
      if (stopped || !shown || audio.paused) return
      started = true
      setAudible(true)
      render()
    },
    { signal: listeners.signal },
  )

  silence.onclick = () => {
    latch.silence()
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
