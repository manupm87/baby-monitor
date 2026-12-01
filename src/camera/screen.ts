import { joinHouse, type Link } from '../link'
import { h, type Screen } from '../screen'
import { T, errorText, fill } from '../texts'
import { captureErrorMessage, startCapture } from './capture'

export const mountCamera: Screen = (root, { code }) => {
  const status = h('p', { className: 'status' })
  const preview = h('video', { defaultMuted: true, muted: true, playsInline: true, autoplay: true })
  root.append(status, preview)

  let stopped = false
  let stream: MediaStream | null = null
  let link: Link | null = null
  const viewers = new Set<string>()
  const showCount = () => (status.textContent = fill(T['cámara estado'], { n: viewers.size }))

  const start = (captured: MediaStream) => {
    stream = captured
    preview.srcObject = captured
    showCount()
    const room = (link = joinHouse(code, 'camera'))
    room.onPeer((peerId, role) => {
      if (role !== 'viewer') return
      viewers.add(peerId)
      showCount()
      room.sendStream(captured, peerId).catch(() => {})
    })
    room.onPeerGone((peerId) => {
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
