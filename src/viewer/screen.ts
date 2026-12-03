import { WakeKeeper } from '../wakelock'
import { describeRoute, routeBadge, type Route } from '../diag'
import { joinHouse, type Link } from '../link'
import { h, type Screen } from '../screen'
import { T, errorText, fill } from '../texts'
import { icon } from '../ui/icons'
import { createAlarm, type Alarm } from './alarm'
import { createComforts } from './comforts'
import { SignalMonitor, type SignalState } from './monitor'
import { AlarmLatch, AudioWatch, liveStatus } from './status'

const DIAG_EVERY_MS = 3000
const TICK_MS = 1000
const SESSION_ACTIONS = ['play', 'pause'] as const
const FULL_CONTROLS_MS = 3000 // en pantalla completa, los controles se van tras este tiempo sin un toque

// La conexión por la que llega `stream` (puede haber otros espectadores conectados), o ninguna.
function connectionFor(link: Link, stream: MediaStream): RTCPeerConnection | undefined {
  const tracks = stream.getTracks()
  return link.connections().find((pc) => pc.getReceivers().some((r) => tracks.includes(r.track)))
}

const warn = (what: string) => (err: unknown) => console.warn(what, err)

// La pantalla del espectador (lo que se pinta; lo que se decide está en status.ts y monitor.ts):
// - la tarjeta del vídeo (`.feed`), con la proporción del vídeo que llega y un halo que sigue el sonido;
//   encima, volver, la píldora de estado y la de red; en su hueco, los anillos mientras no hay imagen y
//   el botón redondo "Toca para ver";
// - avisos en tarjetas bajo el vídeo, y la bandeja (sonido, modo noche, brillo, la línea "Ruta: …");
// - el aviso rojo: un solo contenedor con dos estados. Sin silenciar ocupa toda la pantalla y va al lado
//   de la `.screen`, no dentro (su entrada usa `transform`, que haría de la pantalla el bloque contenedor
//   de la capa fija); silenciado, se recoge en una franja dentro de la tarjeta del vídeo;
// - la pantalla completa: la misma tarjeta, con una clase, ocupa toda la pantalla (el <video> no se mueve
//   ni se crea otra vez, así no se para). Dentro de la página porque el iPhone no tiene pantalla completa
//   para elementos, y la del reproductor nativo taparía la capa roja; donde el navegador la tiene, además
//   se pide para #app (que lleva también la capa roja). Un aviso rojo, perder la imagen o necesitar
//   "Toca para ver" la terminan.
export const mountViewer: Screen = (root, { code, go }) => {
  const back = h('button', { type: 'button', className: 'round' }, icon('back'))
  back.setAttribute('aria-label', T['volver'])
  // La única pieza con el texto de estado (las pruebas la buscan por `.status`).
  const statusDot = h('span', { className: 'dot' })
  const statusText = h('span', {})
  const status = h('p', { className: 'pill status', hidden: true }, statusDot, statusText)
  const netText = h('span', {})
  const net = h('button', { type: 'button', className: 'pill net', hidden: true }, icon('shield'), netText)
  const diag = h('p', { className: 'diag', id: 'viewer-route', hidden: true })
  net.setAttribute('aria-controls', diag.id)
  net.setAttribute('aria-expanded', 'false')

  const tap = h('button', { type: 'button', className: 'tap' }, icon('eye'), h('span', { textContent: T['ver inicio'] }))
  // Hasta el primer toque, dos líneas: qué activa el toque (el sonido y la alarma) y el aviso de que es un
  // apoyo (quien llega por el QR no ve el inicio). Se quitan para siempre al pulsar (no vuelven con el
  // botón, ni en la capa roja); si después hace falta otro toque, sale la ayuda del navegador, sola. Tres
  // líneas no caben bien en la tarjeta de un móvil estrecho o apaisado.
  const tapHelp = h('p', { className: 'tap-help', textContent: T['ver inicio ayuda'], hidden: true })
  const tapNote = h(
    'div',
    { className: 'tap-notes' },
    h('p', { className: 'tap-help', textContent: T['ver inicio aviso'] }),
    h('p', { className: 'tap-help tap-note', textContent: T['aviso apoyo'] }),
  )
  const tapBox = h('div', { className: 'tap-box' }, tap, tapHelp, tapNote)
  const rings = h('div', { className: 'feed-wait' }, h('span', { className: 'ring' }), h('span', { className: 'ring' }), h('span', { className: 'ring' }), icon('moon'))
  rings.setAttribute('aria-hidden', 'true')

  const silence = h('button', { type: 'button', className: 'alarm-silence' }, icon('bell-off'), T['botón alarma'])
  const lostReason = h('p', { className: 'alarm-reason' })
  const quiet = h('p', { className: 'alarm-quiet', hidden: true }, icon('bell-off'), T['alarma silenciada'])
  const alarmIcon = h('div', { className: 'alarm-icon' }, icon('no-signal'))
  const lost = h(
    'div',
    { className: 'alarm', hidden: true },
    alarmIcon,
    h('div', { className: 'alarm-text' }, h('h2', { className: 'alarm-title', textContent: T['ver sin señal'] }), lostReason, quiet),
    silence,
  )
  lost.setAttribute('role', 'alert')

  const longSearch = h('p', { className: 'notice notice-warn', textContent: T['búsqueda larga'], hidden: true })
  const searchInfo = h('p', { className: 'notice notice-warn', hidden: true }) // la cámara está pero no emite (sin alarma)
  const linkError = h('p', { className: 'notice notice-error', hidden: true })
  // La imagen va sin sonido; el sonido sale por un <audio> aparte con el mismo stream, que iOS deja
  // seguir con la pantalla bloqueada. Solo suena después de un toque.
  const video = h('video', { defaultMuted: true, muted: true, playsInline: true, autoplay: true })
  const audio = h('audio', { autoplay: true })
  audio.setAttribute('playsinline', '')
  const expand = h('button', { type: 'button', className: 'round feed-expand', hidden: true }, icon('expand'))
  expand.setAttribute('aria-label', T['ver pantalla completa'])
  // Donde estaba "Volver", que en pantalla completa no se enseña: salir del espectador son dos pasos.
  const collapse = h('button', { type: 'button', className: 'round', hidden: true }, icon('collapse'))
  collapse.setAttribute('aria-label', T['ver salir pantalla completa'])
  // En pantalla completa, el sonido: un resplandor al pie que sigue a --lvl, como el halo.
  const glow = h('div', { className: 'feed-glow' })
  glow.setAttribute('aria-hidden', 'true')
  const feed = h('div', { className: 'feed' }, video, glow, rings, h('div', { className: 'feed-top' }, back, collapse, status, net), expand, tapBox)
  const comforts = createComforts(video, feed, (on) => link?.sendNight(on), () => performance.now())
  comforts.el.hidden = true
  comforts.el.append(diag)
  const stage = h('div', { className: 'viewer-stage' }, feed, longSearch, searchInfo, linkError)
  const screen = h('div', { className: 'screen viewer' }, stage, comforts.el, audio)
  root.append(screen)
  back.onclick = () => go('setup')

  // La línea "Ruta: …" se enseña al tocar la píldora de red, y sola si la ruta sale de la red local.
  let route: Route | null = null
  let routeOpen = false
  const paintRoute = () => {
    const key = route?.lanOnly === true ? 'diag lan' : route?.lanOnly === false ? 'diag no lan' : 'diag sin comprobar'
    diag.textContent = route ? fill(T[key], { local: route.local, remote: route.remote }) : ''
    diag.classList.toggle('bad', route?.lanOnly === false)
    diag.hidden = !route || !(routeOpen || route.lanOnly === false)
    net.hidden = !route
    const badge = routeBadge(route?.lanOnly ?? null)
    netText.textContent = T[badge.key]
    net.className = `pill net pill-${badge.tone}`
    net.setAttribute('aria-expanded', String(!diag.hidden))
  }
  net.onclick = () => {
    routeOpen = !routeOpen
    paintRoute()
  }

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
    const found = pc ? await describeRoute(pc) : null
    if (stopped || s !== shown) return // la cámara cambió mientras tanto
    // "solo red local" solo si se ve; si el navegador oculta las direcciones, "sin comprobar".
    route = found
    paintRoute()
  }

  // ——— Pantalla completa ———
  let fullView = false
  let controlsTimer: ReturnType<typeof setTimeout> | undefined
  // Enseña los controles de encima de la imagen y los quita a los FULL_CONTROLS_MS.
  const showControls = () => {
    feed.classList.remove('controls-off')
    clearTimeout(controlsTimer)
    controlsTimer = setTimeout(() => feed.classList.add('controls-off'), FULL_CONTROLS_MS)
  }
  const enterFull = () => {
    if (fullView || stopped) return
    fullView = true
    feed.classList.add('feed-full')
    root.classList.add('full-view')
    back.hidden = expand.hidden = true
    collapse.hidden = false
    showControls()
    collapse.focus({ preventScroll: true })
    // Dentro del toque. Si no se deja, da igual: la de la página ya está.
    if (typeof root.requestFullscreen === 'function' && !document.fullscreenElement) root.requestFullscreen().catch(() => {})
  }
  // No vuelve sola: hay que pedirla otra vez.
  const exitFull = () => {
    if (!fullView) return
    fullView = false
    clearTimeout(controlsTimer)
    feed.classList.remove('feed-full', 'controls-off')
    root.classList.remove('full-view')
    back.hidden = false
    collapse.hidden = true
    if (document.fullscreenElement === root) document.exitFullscreen().catch(() => {})
  }

  const render = () => {
    const m = monitor
    if (stopped || !m) return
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
      // La ruta y la proporción eran del stream anterior: fuera al momento (la ruta nueva la dice el
      // siguiente diagnóstico; la proporción, el `loadedmetadata` del vídeo nuevo; sin vídeo, 3 / 4).
      route = null
      paintRoute()
      feed.style.removeProperty('--ar')
      if (want) playStream(want)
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
    // Antes de pintar el aviso: con capa roja, sin imagen o con "Toca para ver", fuera la pantalla completa.
    if (view.lost || !shown || view.tap) exitFull()
    expand.hidden = fullView || !shown || view.lost || view.tap
    setAlarm(view.alarm ? (view.reason ?? T['ver sin señal']) : null)
    root.classList.toggle('no-signal', view.lost)
    // Aviso rojo: a pantalla completa hasta que se silencia (detrás, nada se puede pulsar); silenciado,
    // franja sobre el vídeo. Un motivo nuevo deja de estar silenciado (setAlarm) y vuelve a abrirse.
    const full = view.lost && !latch.silenced
    const opening = full && !lost.classList.contains('alarm-full')
    lost.hidden = !view.lost
    lost.classList.toggle('alarm-full', full)
    lost.classList.toggle('alarm-banner', view.lost && latch.silenced)
    const lostHome = full ? root : feed
    if (view.lost && lost.parentElement !== lostHome) lostHome.append(lost)
    screen.inert = full
    lostReason.textContent = view.reason ?? ''
    silence.hidden = latch.silenced
    quiet.hidden = !latch.silenced
    tapBox.hidden = !view.tap
    // Con la capa roja abierta, el botón va en ella: un toque para volver a oír no espera al silencio.
    // Con la franja, justo debajo de la tarjeta: en un vídeo corto, la franja lo taparía.
    if (full) {
      if (tapBox.parentElement !== lost) lost.append(tapBox)
    } else if (view.lost) {
      if (feed.nextElementSibling !== tapBox) feed.after(tapBox)
    } else if (tapBox.parentElement !== feed) feed.append(tapBox)
    // Al abrirse la capa, el foco va a "Silenciar alarma" (sin desplazar nada); abierta, no se le quita.
    if (opening) silence.focus({ preventScroll: true })
    rings.hidden = !!shown || view.lost
    statusText.textContent = view.status
    status.hidden = !view.status
    statusDot.className = `dot ${view.status === T['ver directo'] ? 'dot-ok' : view.status === T['ver buscando'] ? 'dot-muted' : 'dot-warn'}`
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

  // Sesión de audio de Safari. En "playback" el micro no se puede abrir (getUserMedia falla con
  // InvalidStateError): al salir de esta pantalla se deja como estaba, o este mismo dispositivo no
  // podría hacer de cámara sin recargar la página.
  const audioSession = (navigator as { audioSession?: { type: string } }).audioSession
  let audioSessionBefore: string | null = null

  // Dentro de un toque: crea o reanuda el audio de la alarma (iOS solo lo deja sonar así).
  const unlockAudio = () => {
    try {
      // Safari: que el silenciador del iPhone no calle la alarma (si el navegador lo permite).
      if (audioSession) {
        audioSessionBefore ??= audioSession.type // para dejarla como estaba al salir
        audioSession.type = 'playback'
      }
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

  // La tarjeta toma la proporción del vídeo que llega (y la cambia si cambia); antes, 3 / 4.
  const fitFeed = () => {
    if (video.videoWidth > 0 && video.videoHeight > 0) feed.style.setProperty('--ar', `${video.videoWidth} / ${video.videoHeight}`)
  }
  video.addEventListener('loadedmetadata', fitFeed, { signal: listeners.signal })
  video.addEventListener('resize', fitFeed, { signal: listeners.signal })

  expand.onclick = enterFull
  collapse.onclick = () => {
    exitFull()
    render()
    expand.focus({ preventScroll: true })
  }
  // En pantalla completa, un toque con los controles ocultos solo los enseña (no llega a nada más); con
  // ellos a la vista, vuelve a contar.
  feed.addEventListener(
    'click',
    (event) => {
      if (!fullView) return
      if (feed.classList.contains('controls-off')) {
        event.preventDefault()
        event.stopPropagation()
      }
      showControls()
    },
    { capture: true, signal: listeners.signal },
  )
  // Si se sale de la del navegador por otro camino (Esc, un gesto del sistema), también de la de la página.
  // Y si la del navegador llega tarde, cuando ya se salió de la de la página, se deshace.
  document.addEventListener(
    'fullscreenchange',
    () => {
      if (!fullView && document.fullscreenElement === root) return void document.exitFullscreen().catch(() => {})
      if (!fullView || document.fullscreenElement) return
      exitFull()
      render()
    },
    { signal: listeners.signal },
  )
  // Acabada la entrada de la pantalla, fuera su animación: al salir de la pantalla completa (que la quita
  // para que la tarjeta fija cubra la pantalla) no se repite.
  screen.addEventListener(
    'animationend',
    (event) => {
      if (event.target === screen) screen.classList.add('settled')
    },
    { signal: listeners.signal },
  )

  silence.onclick = () => {
    latch.silence()
    alarm?.stop()
    render()
  }

  tap.onclick = () => {
    tapBox.hidden = true
    tapNote.remove()
    tapHelp.hidden = false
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
    exitFull()
    stopped = true
    listeners.abort()
    timers.forEach(clearInterval)
    comforts.dispose()
    alarm?.stop()
    ctx?.close().catch(warn('No se pudo cerrar el audio'))
    if (audioSession && audioSessionBefore !== null) {
      try {
        audioSession.type = audioSessionBefore
      } catch (err) {
        console.warn('No se pudo devolver la sesión de audio a su estado', err)
      }
    }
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
