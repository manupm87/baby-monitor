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

export const mountViewer: Screen = (root, { code }) => {
  const start = h('button', { type: 'button', textContent: T['ver inicio'] })
  const status = h('p', { className: 'status' })
  // Sin `muted`: hay que oír al bebé, y por eso solo se reproduce después de un toque.
  const video = h('video', { playsInline: true, autoplay: true })
  const diag = h('p', { className: 'diag' })
  root.append(start, status, video, diag)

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

  start.onclick = () => {
    start.remove()
    // Llamar a play() dentro del toque desbloquea el sonido de este <video> en iOS.
    video.play().catch(() => {})
    status.textContent = T['ver buscando']
    const room = (link = joinHouse(code, 'viewer'))
    room.onStream((incoming, peerId) => {
      stream = incoming
      streamPeer = peerId
      video.srcObject = incoming
      video.play().catch(() => {})
      status.textContent = T['ver directo']
    })
    room.onPeerGone((peerId) => {
      if (peerId !== streamPeer) return
      stream = streamPeer = null
      video.srcObject = null
      status.textContent = T['ver buscando']
    })
    room.onError((err) => (status.textContent = errorText(err)))
    timer = setInterval(() => void updateDiag(), DIAG_EVERY_MS)
  }

  return () => {
    clearInterval(timer)
    void link?.leave()
    video.srcObject = null
    root.replaceChildren()
  }
}
