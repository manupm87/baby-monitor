import { T, fill } from '../texts'

export type Facing = 'environment' | 'user'

// También la base de applyConstraints (modo noche): applyConstraints sustituye todas las restricciones
// de la pista, así que sin esto se perderían la resolución y la cámara elegida.
export function videoConstraints(facing: Facing): MediaTrackConstraints {
  return { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 15 } }
}

export function captureConstraints(facing: Facing): MediaStreamConstraints {
  return {
    video: videoConstraints(facing),
    // Sin supresión de ruido ni cancelación de eco: queremos oír al bebé, también los ruidos suaves.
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
      : 'desconocido'
  const known = KNOWN.find((k) => k === name)
  if (known) return T[known]
  // Un error que no conocemos: su mensaje también, que es lo único que dice por qué.
  const message = typeof err === 'object' && err !== null ? (err as { message?: unknown }).message : undefined
  const detail = typeof message === 'string' && message.trim() !== '' ? `${name} (${message.trim()})` : name
  return fill(T['otro error de captura'], { name: detail })
}
