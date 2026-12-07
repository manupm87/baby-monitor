import { T } from '../texts'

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

// Without `mediaDevices` (an old browser, or a page that isn't https) getUserMedia doesn't exist: that is
// the same as a browser that can't capture, and it fails like one (a rejection, never a throw).
export function startCapture(facing: Facing): Promise<MediaStream> {
  const media = typeof navigator === 'object' ? navigator.mediaDevices : undefined
  if (typeof media?.getUserMedia !== 'function')
    return Promise.reject(new DOMException('getUserMedia is not available', 'NotSupportedError'))
  return media.getUserMedia(captureConstraints(facing))
}

// The getUserMedia errors with their own plain-language text (each key is the error's name).
const KNOWN = [
  'NotAllowedError',
  'NotFoundError',
  'NotReadableError',
  'NotSupportedError',
  'OverconstrainedError',
  'SecurityError',
  'AbortError',
] as const

const nameOf = (err: unknown): string =>
  typeof err === 'object' && err !== null && typeof (err as { name?: unknown }).name === 'string'
    ? (err as { name: string }).name
    : 'UnknownError'

// What happened and what to do, in plain words: no error names here (they go in captureErrorDetail).
export function captureErrorMessage(err: unknown): string {
  const name = nameOf(err)
  const known = KNOWN.find((k) => k === name)
  return T[known ?? 'other capture error']
}

// The technical side, for "Technical details": the error's name and, if there is one, its message or the
// constraint that couldn't be met (OverconstrainedError), which is the only thing that says why.
export function captureErrorDetail(err: unknown): string {
  const name = nameOf(err)
  const field = (key: 'message' | 'constraint') => {
    const value = typeof err === 'object' && err !== null ? (err as Record<string, unknown>)[key] : undefined
    return typeof value === 'string' ? value.trim() : ''
  }
  const why = field('constraint') || field('message')
  return why ? `${name} (${why})` : name
}
