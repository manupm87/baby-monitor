import { test, expect } from 'vitest'
import { describeControls, frameRateReached, nightConstraints, nightDisplay } from '../src/camera/night'

// Capabilities the DOM types don't know (exposureCompensation, torch, zoom…).
const caps = (c: Record<string, unknown>) => c as MediaTrackCapabilities

test('no capabilities: only the frame rate', () => {
  expect(nightConstraints(undefined, true)).toEqual({ frameRate: 5 })
  expect(nightConstraints(undefined, false)).toEqual({ frameRate: 15 })
  expect(nightConstraints(caps({}), true)).toEqual({ frameRate: 5 })
})

test('with a range of 1 to 60 fps it asks for 5', () => {
  expect(nightConstraints(caps({ frameRate: { min: 1, max: 60 } }), true)).toEqual({ frameRate: 5 })
})

test('never below the device minimum', () => {
  expect(nightConstraints(caps({ frameRate: { min: 10, max: 30 } }), true)).toEqual({ frameRate: 10 })
})

test('with exposure compensation, it sets it to the maximum and keeps automatic exposure', () => {
  const c = caps({ frameRate: { min: 1, max: 30 }, exposureCompensation: { min: -2, max: 2, step: 0.1 }, exposureMode: ['manual', 'continuous'] })
  expect(nightConstraints(c, true)).toEqual({
    frameRate: 5,
    advanced: [{ exposureMode: 'continuous' }, { exposureCompensation: 2 }],
  })
})

test('without continuous exposure it does not ask for it', () => {
  const c = caps({ exposureCompensation: { min: -3, max: 3 }, exposureMode: ['manual'] })
  expect(nightConstraints(c, true)).toEqual({ frameRate: 5, advanced: [{ exposureCompensation: 3 }] })
})

test('off goes back to 15 fps and compensation 0', () => {
  const c = caps({ frameRate: { min: 1, max: 30 }, exposureCompensation: { min: -2, max: 2 }, exposureMode: ['continuous'] })
  expect(nightConstraints(c, false)).toEqual({ frameRate: 15, advanced: [{ exposureCompensation: 0 }] })
})

test('off clamps 15 fps and compensation 0 to what the device supports', () => {
  const c = caps({ frameRate: { min: 20, max: 30 }, exposureCompensation: { min: 1, max: 3 } })
  expect(nightConstraints(c, false)).toEqual({ frameRate: 20, advanced: [{ exposureCompensation: 1 }] })
})

test('a range without numbers does not count', () => {
  const c = caps({ frameRate: {}, exposureCompensation: { min: 'x' } })
  expect(nightConstraints(c, true)).toEqual({ frameRate: 5 })
})

test('night mode counts only if the track says it runs at those fps (or says nothing)', () => {
  expect(frameRateReached({ frameRate: 5 }, { frameRate: 5 })).toBe(true)
  expect(frameRateReached({ frameRate: 5.4 }, { frameRate: 5 })).toBe(true)
  expect(frameRateReached({ frameRate: 15 }, { frameRate: 5 })).toBe(false) // resolved, but did not apply it
  expect(frameRateReached({ frameRate: 15 }, { frameRate: 15 })).toBe(true)
  expect(frameRateReached({}, { frameRate: 5 })).toBe(true) // the browser does not report: the resolution counts
  expect(frameRateReached({ frameRate: 15 }, {})).toBe(true)
})

test('camera screen: off and not asked for, no warning', () => {
  expect(nightDisplay({ wanted: false, on: false, settled: true })).toEqual({ pressed: false, label: 'night off', warn: false })
})

test('camera screen: asked for with an attempt in progress, no warning yet', () => {
  expect(nightDisplay({ wanted: true, on: false, settled: false })).toEqual({ pressed: false, label: 'night off', warn: false })
})

test('camera screen: asked for, attempt finished and failed, warning', () => {
  expect(nightDisplay({ wanted: true, on: false, settled: true })).toEqual({ pressed: false, label: 'night off', warn: true })
})

test('camera screen: on, pressed and no warning', () => {
  expect(nightDisplay({ wanted: true, on: true, settled: true })).toEqual({ pressed: true, label: 'night on', warn: false })
  expect(nightDisplay({ wanted: true, on: true, settled: false })).toEqual({ pressed: true, label: 'night on', warn: false })
})

test('camera screen: turning off (no longer wanted, attempt in progress), still pressed and no warning', () => {
  expect(nightDisplay({ wanted: false, on: true, settled: false })).toEqual({ pressed: true, label: 'night on', warn: false })
})

test('describes the controls the camera offers', () => {
  expect(describeControls(undefined)).toBe('Controles de cámara: ninguno')
  expect(describeControls(caps({ width: { min: 1, max: 1920 } }))).toBe('Controles de cámara: ninguno')
  expect(
    describeControls(
      caps({
        zoom: { min: 1, max: 10 },
        torch: true,
        exposureCompensation: { min: -2, max: 2 },
        frameRate: { min: 1, max: 60.000030517578125 },
      }),
    ),
  ).toBe('Controles de cámara: frameRate 1–60, exposureCompensation, torch, zoom')
  expect(
    describeControls(
      caps({
        frameRate: {},
        exposureMode: ['continuous'],
        exposureTime: { min: 1, max: 100 },
        iso: { min: 50, max: 800 },
        torch: false,
        focusMode: [],
        whiteBalanceMode: ['continuous'],
      }),
    ),
  ).toBe('Controles de cámara: frameRate, exposureMode, exposureTime, iso, whiteBalanceMode')
})
