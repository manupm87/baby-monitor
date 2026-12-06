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

test('healthy capture with the audio muted', () => {
  expect(describeCapture({ ...base, tracks: [video(), audio({ muted: true })] })).toBe(
    'Captura: t=12.3 s · vista previa reproduciendo (4) · vídeo live · audio live, silenciada · vigilante OK · reinicios 0',
  )
})

test('after several restarts', () => {
  expect(
    describeCapture({
      ...base,
      time: 0.4,
      paused: true,
      videoReady: 2,
      watchdogOk: false,
      restarts: 3,
      lastReason: 'no new frames',
    }),
  ).toBe('Captura: t=0.4 s · vista previa en pausa (2) · vídeo live · audio live · vigilante PARADO · reinicios 3 (último: sin avance de imagen)')
})

test('no audio track', () => {
  expect(describeCapture({ ...base, tracks: [video()] })).toBe(
    'Captura: t=12.3 s · vista previa reproduciendo (4) · vídeo live · sin audio · vigilante OK · reinicios 0',
  )
})

test('no video track', () => {
  expect(describeCapture({ ...base, tracks: [audio()] })).toContain(' · sin vídeo · audio live · ')
})

test('video track ended', () => {
  expect(describeCapture({ ...base, tracks: [video({ readyState: 'ended' }), audio()] })).toContain(' · vídeo ended · audio live · ')
})

test('track disabled', () => {
  expect(describeCapture({ ...base, tracks: [video({ enabled: false }), audio({ muted: true, enabled: false })] })).toContain(
    ' · vídeo live, desactivada · audio live, silenciada, desactivada · ',
  )
})

test('error from the last restart', () => {
  expect(
    describeCapture({ ...base, watchdogOk: false, restarts: 1, lastReason: 'track ended', lastError: 'NotReadableError' }),
  ).toMatch(/ · vigilante PARADO · reinicios 1 \(último: pista terminada, error NotReadableError\)$/)
})

test('in the background', () => {
  expect(describeCapture({ ...base, visible: false })).toMatch(/ · reinicios 0 · en segundo plano$/)
})

test('restartReason: missing track', () => {
  expect(restartReason([video()])).toBe('missing track')
  expect(restartReason([audio()])).toBe('missing track')
  expect(restartReason([])).toBe('missing track')
})

test('restartReason: track ended', () => {
  expect(restartReason([video({ readyState: 'ended' }), audio()])).toBe('track ended')
})

test('restartReason: track muted', () => {
  expect(restartReason([video(), audio({ muted: true })])).toBe('track muted')
})

test('restartReason: no new frames', () => {
  expect(restartReason([video(), audio()])).toBe('no new frames')
})

test('restartReason: precedence missing > ended > muted > no new frames', () => {
  expect(restartReason([video({ readyState: 'ended', muted: true })])).toBe('missing track')
  expect(restartReason([video({ readyState: 'ended' }), audio({ muted: true })])).toBe('track ended')
  expect(restartReason([video({ muted: true }), audio({ muted: true })])).toBe('track muted')
})
