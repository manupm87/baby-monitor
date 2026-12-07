import { test, expect } from 'vitest'
import { captureConstraints, captureErrorDetail, captureErrorMessage, startCapture } from '../src/camera/capture'
import { T } from '../src/texts'

test('the capture asks for the back camera, 720p at 15 fps and audio without noise suppression', () => {
  expect(captureConstraints('environment')).toEqual({
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 15 } },
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
  })
})

const e = (name: string, message = 'x') => Object.assign(new Error(message), { name })

test('captureErrorMessage gives each known getUserMedia error its plain-language text', () => {
  for (const name of [
    'NotAllowedError',
    'NotFoundError',
    'NotReadableError',
    'NotSupportedError',
    'OverconstrainedError',
    'SecurityError',
    'AbortError',
  ] as const) {
    expect(captureErrorMessage(e(name))).toBe(T[name])
    // As a DOMException too, which is what browsers throw.
    expect(captureErrorMessage(new DOMException('x', name))).toBe(T[name])
  }
  expect(captureErrorMessage(e('NotSupportedError'))).toBe('Este navegador no puede usar la cámara. Abre la página en Safari o Chrome.')
})

test('captureErrorMessage never shows a technical name: an unknown error gets the generic text', () => {
  expect(captureErrorMessage('boom')).toBe(T['other capture error'])
  expect(captureErrorMessage({ name: 'InvalidStateError', message: 'Failed to start the audio device' })).toBe(T['other capture error'])
  expect(captureErrorMessage(null)).toBe(T['other capture error'])
  for (const text of [T['other capture error'], T.NotSupportedError, T.OverconstrainedError, T.SecurityError, T.AbortError])
    expect(text).not.toMatch(/Error\b/)
})

test('captureErrorDetail carries the technical name, with the message or the failed constraint', () => {
  expect(captureErrorDetail(e('NotAllowedError', 'Permission denied'))).toBe('NotAllowedError (Permission denied)')
  expect(captureErrorDetail({ name: 'InvalidStateError', message: '' })).toBe('InvalidStateError')
  expect(captureErrorDetail('boom')).toBe('UnknownError')
  // OverconstrainedError says which constraint couldn't be met: that is what matters.
  expect(captureErrorDetail({ name: 'OverconstrainedError', message: '', constraint: 'facingMode' })).toBe('OverconstrainedError (facingMode)')
})

test('without mediaDevices (old browser or not https), startCapture rejects with NotSupportedError', async () => {
  const nav = globalThis.navigator as { mediaDevices?: unknown }
  const before = Object.getOwnPropertyDescriptor(nav, 'mediaDevices')
  Object.defineProperty(nav, 'mediaDevices', { value: undefined, configurable: true })
  try {
    const err = await startCapture('environment').then(
      () => null,
      (reason: unknown) => reason,
    )
    expect(err).toBeInstanceOf(DOMException)
    expect(captureErrorMessage(err)).toBe(T.NotSupportedError)
  } finally {
    if (before) Object.defineProperty(nav, 'mediaDevices', before)
    else delete nav.mediaDevices
  }
})
