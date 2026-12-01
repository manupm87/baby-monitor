import { joinHouse, type Link } from '../link'
import { h, type Screen } from '../screen'
import { T, errorText, fill } from '../texts'
import { captureErrorMessage, startCapture } from './capture'

export const mountCamera: Screen = (root, { code, go }) => {
  const back = h('button', { type: 'button', className: 'secondary', textContent: T['volver'] })
  back.onclick = () => go('setup')
  const status = h('p', { className: 'status' })
  const preview = h('video', { defaultMuted: true, muted: true, playsInline: true, autoplay: true })
  root.append(back, status, preview)

  let stopped = false
  let stream: MediaStream | null = null
  let link: Link | null = null
  const present = new Set<string>() // espectadores que saludaron y no se han ido
  const viewers = new Set<string>() // los que además ya reciben el vídeo
  const showCount = () => (status.textContent = fill(T['cámara estado'], { n: viewers.size }))

  const start = (captured: MediaStream) => {
    stream = captured
    preview.srcObject = captured
    showCount()
    const room = (link = joinHouse(code, 'camera'))
    room.onPeer((peerId, role) => {
      if (role !== 'viewer') return
      present.add(peerId)
      room.sendStream(captured, peerId).then(
        () => {
          // Si se fue mientras tanto, o la pantalla ya no está, no cuenta.
          if (stopped || !present.has(peerId)) return
          viewers.add(peerId)
          showCount()
        },
        (err: unknown) => console.warn('No se pudo enviar el vídeo al espectador', peerId, err),
      )
    })
    room.onPeerGone((peerId) => {
      present.delete(peerId)
      if (viewers.delete(peerId)) showCount()
    })
    room.onError((err) => (status.textContent = errorText(err)))
  }

  startCapture('environment').then(
    (captured) => {
      if (stopped) captured.getTracks().forEach((t) => t.stop())
      else start(captured)
    },
    (err: unknown) => {
      if (!stopped) status.textContent = captureErrorMessage(err)
    },
  )

  return () => {
    stopped = true
    stream?.getTracks().forEach((t) => t.stop())
    void link?.leave()
    preview.srcObject = null
    root.replaceChildren()
  }
}
