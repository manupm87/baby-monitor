import { test, expect } from 'vitest'
import { describeControls, frameRateReached, nightConstraints } from '../src/camera/night'

// Capacidades que los tipos del DOM no conocen (exposureCompensation, torch, zoom…).
const caps = (c: Record<string, unknown>) => c as MediaTrackCapabilities

test('sin capacidades: solo la tasa de fotogramas', () => {
  expect(nightConstraints(undefined, true)).toEqual({ frameRate: 5 })
  expect(nightConstraints(undefined, false)).toEqual({ frameRate: 15 })
  expect(nightConstraints(caps({}), true)).toEqual({ frameRate: 5 })
})

test('con un rango de 1 a 60 fps pide 5', () => {
  expect(nightConstraints(caps({ frameRate: { min: 1, max: 60 } }), true)).toEqual({ frameRate: 5 })
})

test('nunca por debajo del mínimo del dispositivo', () => {
  expect(nightConstraints(caps({ frameRate: { min: 10, max: 30 } }), true)).toEqual({ frameRate: 10 })
})

test('con compensación de exposición, la pone al máximo y mantiene la exposición automática', () => {
  const c = caps({ frameRate: { min: 1, max: 30 }, exposureCompensation: { min: -2, max: 2, step: 0.1 }, exposureMode: ['manual', 'continuous'] })
  expect(nightConstraints(c, true)).toEqual({
    frameRate: 5,
    advanced: [{ exposureMode: 'continuous' }, { exposureCompensation: 2 }],
  })
})

test('sin exposición continua no la pide', () => {
  const c = caps({ exposureCompensation: { min: -3, max: 3 }, exposureMode: ['manual'] })
  expect(nightConstraints(c, true)).toEqual({ frameRate: 5, advanced: [{ exposureCompensation: 3 }] })
})

test('apagado vuelve a 15 fps y a compensación 0', () => {
  const c = caps({ frameRate: { min: 1, max: 30 }, exposureCompensation: { min: -2, max: 2 }, exposureMode: ['continuous'] })
  expect(nightConstraints(c, false)).toEqual({ frameRate: 15, advanced: [{ exposureCompensation: 0 }] })
})

test('apagado ajusta 15 fps y la compensación 0 a lo que admite el dispositivo', () => {
  const c = caps({ frameRate: { min: 20, max: 30 }, exposureCompensation: { min: 1, max: 3 } })
  expect(nightConstraints(c, false)).toEqual({ frameRate: 20, advanced: [{ exposureCompensation: 1 }] })
})

test('un rango sin números no cuenta', () => {
  const c = caps({ frameRate: {}, exposureCompensation: { min: 'x' } })
  expect(nightConstraints(c, true)).toEqual({ frameRate: 5 })
})

test('el modo noche cuenta solo si la pista dice que va a esos fps (o no lo dice)', () => {
  expect(frameRateReached({ frameRate: 5 }, { frameRate: 5 })).toBe(true)
  expect(frameRateReached({ frameRate: 5.4 }, { frameRate: 5 })).toBe(true)
  expect(frameRateReached({ frameRate: 15 }, { frameRate: 5 })).toBe(false) // resolvió, pero no lo aplicó
  expect(frameRateReached({ frameRate: 15 }, { frameRate: 15 })).toBe(true)
  expect(frameRateReached({}, { frameRate: 5 })).toBe(true) // el navegador no informa: vale lo que resolvió
  expect(frameRateReached({ frameRate: 15 }, {})).toBe(true)
})

test('describe los controles que ofrece la cámara', () => {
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
