import { test, expect } from 'vitest'
import { captureConstraints, captureErrorMessage } from '../src/camera/capture'
import { T } from '../src/texts'

test('the capture asks for the back camera, 720p at 15 fps and audio without noise suppression', () => {
  expect(captureConstraints('environment')).toEqual({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 15 } },
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
  })
})

test('captureErrorMessage translates the known errors', () => {
  const e = (name: string) => Object.assign(new Error('x'), { name })
  expect(captureErrorMessage(e('NotAllowedError'))).toBe(T.NotAllowedError)
  expect(captureErrorMessage(e('NotFoundError'))).toBe(T.NotFoundError)
  expect(captureErrorMessage(e('NotReadableError'))).toBe(T.NotReadableError)
  expect(captureErrorMessage(e('OverconstrainedError'))).toBe('No se ha podido iniciar la cámara: OverconstrainedError (x)')
  expect(captureErrorMessage('boom')).toBe('No se ha podido iniciar la cámara: UnknownError')
  // An error we don't know: its message too, which is the only thing that says why.
  expect(captureErrorMessage({ name: 'InvalidStateError', message: 'Failed to start the audio device' })).toBe(
    'No se ha podido iniciar la cámara: InvalidStateError (Failed to start the audio device)',
  )
  expect(captureErrorMessage({ name: 'InvalidStateError', message: '' })).toBe('No se ha podido iniciar la cámara: InvalidStateError')
})
