import { test, expect } from 'vitest'
import { describeCapture, restartReason, type CaptureDiag, type TrackInfo } from '../src/camera/capturediag'

const video = (over: Partial<TrackInfo> = {}): TrackInfo => ({ kind: 'video', readyState: 'live', muted: false, enabled: true, ...over })
const audio = (over: Partial<TrackInfo> = {}): TrackInfo => ({ kind: 'audio', readyState: 'live', muted: false, enabled: true, ...over })

const base: CaptureDiag = {
  time: 12.34,
  paused: false,
  videoReady: 4,
  tracks: [video(), audio()],
  watchdogOk: true,
  restarts: 0,
  lastReason: null,
  lastError: null,
  visible: true,
}

test('captura sana con el audio silenciado', () => {
  expect(describeCapture({ ...base, tracks: [video(), audio({ muted: true })] })).toBe(
    'Captura: t=12.3 s · vista previa reproduciendo (4) · vídeo live · audio live, silenciada · vigilante OK · reinicios 0',
  )
})

test('tras varios reinicios', () => {
  expect(
    describeCapture({
      ...base,
      time: 0.4,
      paused: true,
      videoReady: 2,
      watchdogOk: false,
      restarts: 3,
      lastReason: 'sin avance de imagen',
    }),
  ).toBe('Captura: t=0.4 s · vista previa en pausa (2) · vídeo live · audio live · vigilante PARADO · reinicios 3 (último: sin avance de imagen)')
})

test('sin pista de audio', () => {
  expect(describeCapture({ ...base, tracks: [video()] })).toBe(
    'Captura: t=12.3 s · vista previa reproduciendo (4) · vídeo live · sin audio · vigilante OK · reinicios 0',
  )
})

test('sin pista de vídeo', () => {
  expect(describeCapture({ ...base, tracks: [audio()] })).toContain(' · sin vídeo · audio live · ')
})

test('pista de vídeo terminada', () => {
  expect(describeCapture({ ...base, tracks: [video({ readyState: 'ended' }), audio()] })).toContain(' · vídeo ended · audio live · ')
})

test('pista desactivada', () => {
  expect(describeCapture({ ...base, tracks: [video({ enabled: false }), audio({ muted: true, enabled: false })] })).toContain(
    ' · vídeo live, desactivada · audio live, silenciada, desactivada · ',
  )
})

test('error del último reinicio', () => {
  expect(
    describeCapture({ ...base, watchdogOk: false, restarts: 1, lastReason: 'pista terminada', lastError: 'NotReadableError' }),
  ).toMatch(/ · vigilante PARADO · reinicios 1 \(último: pista terminada, error NotReadableError\)$/)
})

test('en segundo plano', () => {
  expect(describeCapture({ ...base, visible: false })).toMatch(/ · reinicios 0 · en segundo plano$/)
})

test('restartReason: falta una pista', () => {
  expect(restartReason([video()])).toBe('falta una pista')
  expect(restartReason([audio()])).toBe('falta una pista')
  expect(restartReason([])).toBe('falta una pista')
})

test('restartReason: pista terminada', () => {
  expect(restartReason([video({ readyState: 'ended' }), audio()])).toBe('pista terminada')
})

test('restartReason: pista silenciada', () => {
  expect(restartReason([video(), audio({ muted: true })])).toBe('pista silenciada')
})

test('restartReason: sin avance de imagen', () => {
  expect(restartReason([video(), audio()])).toBe('sin avance de imagen')
})

test('restartReason: precedencia falta > terminada > silenciada > sin avance', () => {
  expect(restartReason([video({ readyState: 'ended', muted: true })])).toBe('falta una pista')
  expect(restartReason([video({ readyState: 'ended' }), audio({ muted: true })])).toBe('pista terminada')
  expect(restartReason([video({ muted: true }), audio({ muted: true })])).toBe('pista silenciada')
})
