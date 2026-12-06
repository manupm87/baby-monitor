import { T, fill } from '../texts'

export type Facing = 'environment' | 'user'

// Also the base for applyConstraints (night mode): applyConstraints replaces all of the track's
// constraints, so without this the resolution and the chosen camera would be lost.
export function videoConstraints(facing: Facing): MediaTrackConstraints {
  return { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 15 } }
}

export function captureConstraints(facing: Facing): MediaStreamConstraints {
  return {
    video: videoConstraints(facing),
    // No noise suppression or echo cancellation: we want to hear the baby, soft sounds included.
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
  }
}

export function startCapture(facing: Facing): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia(captureConstraints(facing))
}

const KNOWN = ['NotAllowedError', 'NotFoundError', 'NotReadableError'] as const

export function captureErrorMessage(err: unknown): string {
  const name =
    typeof err === 'object' && err !== null && typeof (err as { name?: unknown }).name === 'string'
      ? (err as { name: string }).name
      : 'UnknownError'
  const known = KNOWN.find((k) => k === name)
  if (known) return T[known]
  // An error we don't know: its message too, which is the only thing that says why.

  const message = typeof err === 'object' && err !== null ? (err as { message?: unknown }).message : undefined
  const detail = typeof message === 'string' && message.trim() !== '' ? `${name} (${message.trim()})` : name
  return fill(T['other capture error'], { name: detail })
}
