import { describeRoute } from '../diag'
import { joinHouse, type Link } from '../link'
import { h, type Screen } from '../screen'
import { T, errorText, fill } from '../texts'

const DIAG_EVERY_MS = 3000

// La conexión por la que llega `stream` (puede haber otros espectadores conectados); si no se reconoce, la primera.
function connectionFor(link: Link, stream: MediaStream | null): RTCPeerConnection | undefined {
  const all = link.connections()
  const tracks = stream?.getTracks() ?? []
  return all.find((pc) => pc.getReceivers().some((r) => tracks.includes(r.track))) ?? all[0]
}

export const mountViewer: Screen = (root, { code, go }) => {
  const back = h('button', { type: 'button', className: 'secondary', textContent: T['volver'] })
  const tap = h('button', { type: 'button', textContent: T['ver inicio'] })
  const status = h('p', { className: 'status' })
  // Sin `muted`: hay que oír al bebé, y por eso solo se reproduce después de un toque.
  const video = h('video', { playsInline: true, autoplay: true })
  const diag = h('p', { className: 'diag' })
  root.append(back, tap, status, video, diag)
  back.onclick = () => go('setup')

  let stopped = false
  let link: Link | null = null
  let stream: MediaStream | null = null
  let streamPeer: string | null = null
  let timer: ReturnType<typeof setInterval> | undefined

  const updateDiag = async () => {
    const pc = link && connectionFor(link, stream)
    const route = pc ? await describeRoute(pc) : null
    diag.textContent = route ? fill(T[route.lanOnly ? 'diag lan' : 'diag no lan'], { local: route.local, remote: route.remote }) : ''
    diag.classList.toggle('bad', route?.lanOnly === false)
  }

  // "En directo" solo cuando de verdad se reproduce; si el navegador lo impide (iOS sin toque),
  // vuelve el botón para que un toque lo reintente. Una respuesta tardía (tras desmontar o
  // con otro stream ya puesto) no toca la pantalla.
  const playStream = (playing: MediaStream) => {
    video.play().then(
      () => {
        if (stopped || stream !== playing) return
        tap.hidden = true
        status.textContent = T['ver directo']
      },
      () => {
        if (stopped || stream !== playing) return
        status.textContent = '' // no está en directo hasta que el toque lo arranque
        tap.hidden = false
      },
    )
  }

  const join = () => {
    status.textContent = T['ver buscando']
    const room = (link = joinHouse(code, 'viewer'))
    room.onStream((incoming, peerId) => {
      stream = incoming
      streamPeer = peerId
      video.srcObject = incoming
      playStream(incoming)
    })
    room.onPeerGone((peerId) => {
      if (peerId !== streamPeer) return
      stream = streamPeer = null
      video.srcObject = null
      tap.hidden = true
      status.textContent = T['ver buscando']
    })
    room.onError((err) => (status.textContent = errorText(err)))
    timer = setInterval(() => void updateDiag(), DIAG_EVERY_MS)
  }

  tap.onclick = () => {
    tap.hidden = true
    if (stream) return playStream(stream) // ya llegó el vídeo: reintentar play(), sin volver a entrar en la sala
    // Llamar a play() dentro del toque desbloquea el sonido de este <video> en iOS.
    video.play().catch(() => {})
    join()
  }

  return () => {
    stopped = true
    clearInterval(timer)
    void link?.leave()
    video.srcObject = null
    root.replaceChildren()
  }
}
