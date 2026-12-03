import { test, expect } from 'vitest'
import { captureConstraints, captureErrorMessage } from '../src/camera/capture'
import { T } from '../src/texts'

test('la captura pide cámara trasera, 720p a 15 fps y audio sin supresión de ruido', () => {
  expect(captureConstraints('environment')).toEqual({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 15 } },
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
  })
})

test('captureErrorMessage traduce los errores conocidos', () => {
  const e = (name: string) => Object.assign(new Error('x'), { name })
  expect(captureErrorMessage(e('NotAllowedError'))).toBe(T.NotAllowedError)
  expect(captureErrorMessage(e('NotFoundError'))).toBe(T.NotFoundError)
  expect(captureErrorMessage(e('NotReadableError'))).toBe(T.NotReadableError)
  expect(captureErrorMessage(e('OverconstrainedError'))).toBe('No se ha podido iniciar la cámara: OverconstrainedError (x)')
  expect(captureErrorMessage('boom')).toBe('No se ha podido iniciar la cámara: desconocido')
  // Un error que no conocemos: su mensaje también, que es lo único que dice por qué.
  expect(captureErrorMessage({ name: 'InvalidStateError', message: 'Failed to start the audio device' })).toBe(
    'No se ha podido iniciar la cámara: InvalidStateError (Failed to start the audio device)',
  )
  expect(captureErrorMessage({ name: 'InvalidStateError', message: '' })).toBe('No se ha podido iniciar la cámara: InvalidStateError')
})
