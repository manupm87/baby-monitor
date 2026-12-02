import { test, expect, beforeEach } from 'vitest'
import { SignalMonitor } from '../src/viewer/monitor'

let t = 0
const now = () => t
beforeEach(() => {
  t = 0
})

const ok = { captureOk: true }
const notOk = { captureOk: false }

function live(m: SignalMonitor) {
  m.cameraJoined('cam')
  m.streamArrived('cam')
  m.beat('cam', ok)
  m.tick()
}

test('empieza buscando', () => {
  const m = new SignalMonitor(now)
  expect(m.state).toBe('buscando')
  expect(m.reason).toBe(null)
})

test('en directo con cámara, stream y latido', () => {
  const m = new SignalMonitor(now)
  live(m)
  expect(m.state).toBe('en-directo')
  expect(m.reason).toBe(null)
  expect(m.cameraId).toBe('cam')
})

test('sin stream no hay directo', () => {
  const m = new SignalMonitor(now)
  m.cameraJoined('cam')
  m.beat('cam', ok)
  m.tick()
  expect(m.state).toBe('buscando')
})

test('sin latidos durante 8 s', () => {
  const m = new SignalMonitor(now)
  live(m)
  t = 7999
  m.tick()
  expect(m.state).toBe('en-directo')
  t = 8000
  m.tick()
  expect(m.state).toBe('sin-senal')
  expect(m.reason).toBe('sin-latido')
})

test('la cámara avisa de que no graba', () => {
  const m = new SignalMonitor(now)
  live(m)
  m.beat('cam', notOk)
  m.tick()
  expect(m.state).toBe('sin-senal')
  expect(m.reason).toBe('camara-parada')
})

test('la cámara se va', () => {
  const m = new SignalMonitor(now)
  live(m)
  m.peerLeft('cam')
  expect(m.state).toBe('sin-senal')
  expect(m.reason).toBe('camara-salio')
  expect(m.cameraId).toBe(null)
})

test('se recupera al volver los latidos', () => {
  const m = new SignalMonitor(now)
  live(m)
  t = 7999
  m.tick()
  t = 8000
  m.tick()
  expect(m.reason).toBe('sin-latido')
  t = 20000
  m.beat('cam', ok)
  m.tick()
  expect(m.state).toBe('en-directo')
  expect(m.reason).toBe(null)
})

test('tras irse la cámara hace falta stream nuevo', () => {
  const m = new SignalMonitor(now)
  live(m)
  m.peerLeft('cam')
  m.cameraJoined('cam2')
  m.beat('cam2', ok)
  m.tick()
  expect(m.state).toBe('sin-senal')
  expect(m.streamArrived('cam2')).toBe(true)
  m.tick()
  expect(m.state).toBe('en-directo')
  expect(m.cameraId).toBe('cam2')
})

test('ignora una segunda cámara', () => {
  const m = new SignalMonitor(now)
  live(m)
  m.cameraJoined('otra')
  expect(m.streamArrived('otra')).toBe(false)
  m.beat('otra', notOk)
  m.tick()
  expect(m.state).toBe('en-directo')
  expect(m.cameraId).toBe('cam')
})

test('que se vaya un espectador no afecta', () => {
  const m = new SignalMonitor(now)
  live(m)
  m.peerLeft('visor')
  expect(m.state).toBe('en-directo')
})

test('búsqueda larga', () => {
  const m = new SignalMonitor(now)
  t = 29999
  m.tick()
  expect(m.searchingTooLong).toBe(false)
  t = 30000
  m.tick()
  expect(m.searchingTooLong).toBe(true)
  expect(m.state).toBe('buscando')
})

test('onChange solo avisa en los cambios', () => {
  const m = new SignalMonitor(now)
  const calls: unknown[] = []
  m.onChange((state, reason) => calls.push([state, reason]))
  live(m)
  m.tick()
  m.tick()
  m.tick()
  expect(calls).toEqual([['en-directo', null]])
})

// Secuencias que la lista del plan no recoge.

test('buscando nunca pasa a sin señal', () => {
  const m = new SignalMonitor(now)
  m.cameraJoined('cam')
  m.beat('cam', notOk)
  m.tick()
  t = 60000
  m.tick()
  m.peerLeft('cam')
  expect(m.state).toBe('buscando')
  expect(m.cameraId).toBe(null)
  expect(m.searchingTooLong).toBe(true)
})

test('un latido antes del saludo no cuenta', () => {
  const m = new SignalMonitor(now)
  m.beat('cam', ok)
  m.cameraJoined('cam')
  m.streamArrived('cam')
  m.tick()
  expect(m.state).toBe('buscando')
  t = 2000
  m.beat('cam', ok)
  expect(m.state).toBe('en-directo')
})

test('un stream que llega antes del saludo cuenta cuando saluda', () => {
  const m = new SignalMonitor(now)
  expect(m.streamArrived('cam')).toBe(false) // aún no es la cámara elegida
  m.cameraJoined('cam')
  m.beat('cam', ok)
  expect(m.state).toBe('en-directo')
})

test('con dos cámaras, si se va la elegida, sin señal y luego la otra', () => {
  const m = new SignalMonitor(now)
  live(m)
  m.cameraJoined('otra')
  m.streamArrived('otra')
  m.beat('otra', ok)
  m.peerLeft('cam')
  expect(m.state).toBe('sin-senal')
  expect(m.reason).toBe('camara-salio')
  expect(m.cameraId).toBe('otra')
  t = 2000
  m.beat('otra', ok)
  expect(m.state).toBe('en-directo')
})

test('el motivo se actualiza dentro de sin señal y avisa del cambio', () => {
  const m = new SignalMonitor(now)
  const calls: unknown[] = []
  m.onChange((state, reason) => calls.push([state, reason]))
  live(m)
  t = 7999
  m.tick()
  t = 8000
  m.tick()
  t = 9000
  m.beat('cam', notOk)
  expect(m.reason).toBe('camara-parada')
  expect(calls).toEqual([
    ['en-directo', null],
    ['sin-senal', 'sin-latido'],
    ['sin-senal', 'camara-parada'],
  ])
})

test('un saludo repetido de la cámara elegida no reinicia nada', () => {
  const m = new SignalMonitor(now)
  live(m)
  m.cameraJoined('cam')
  m.tick()
  expect(m.state).toBe('en-directo')
})

// Al reanudarse la página tras estar congelada (iPhone bloqueado), los latidos en cola pueden
// llegar después del primer tick(): una prórroga, una sola vez, hasta el siguiente latido.

test('reanudar tras congelarse con latidos en cola no alarma', () => {
  const m = new SignalMonitor(now)
  live(m)
  t = 60000
  m.tick()
  expect(m.state).toBe('en-directo')
  m.beat('cam', ok)
  m.tick()
  expect(m.state).toBe('en-directo')
})

test('reanudar sin latidos alarma al agotar la prórroga', () => {
  const m = new SignalMonitor(now)
  live(m)
  t = 60000
  m.tick()
  expect(m.state).toBe('en-directo')
  t = 64999
  m.tick()
  expect(m.state).toBe('en-directo')
  t = 65000
  m.tick()
  expect(m.state).toBe('sin-senal')
  expect(m.reason).toBe('sin-latido')
})

test('ticks muy espaciados sin latidos no posponen indefinidamente', () => {
  const m = new SignalMonitor(now)
  live(m)
  t = 60000
  m.tick()
  expect(m.state).toBe('en-directo')
  t = 120000
  m.tick()
  expect(m.state).toBe('sin-senal')
  expect(m.reason).toBe('sin-latido')
})

test('la prórroga se rearma con un latido', () => {
  const m = new SignalMonitor(now)
  live(m)
  t = 60000
  m.tick()
  m.beat('cam', ok)
  t = 120000
  m.tick()
  expect(m.state).toBe('en-directo')
  t = 125000
  m.tick()
  expect(m.state).toBe('sin-senal')
  expect(m.reason).toBe('sin-latido')
})

test('la prórroga no retrasa que la cámara se vaya', () => {
  const m = new SignalMonitor(now)
  live(m)
  t = 60000
  m.tick()
  m.peerLeft('cam')
  expect(m.state).toBe('sin-senal')
  expect(m.reason).toBe('camara-salio')
})

test('la prórroga no retrasa un latido de cámara parada', () => {
  const m = new SignalMonitor(now)
  live(m)
  t = 60000
  m.tick()
  m.beat('cam', notOk)
  m.tick()
  expect(m.state).toBe('sin-senal')
  expect(m.reason).toBe('camara-parada')
})

test('sin reanudar no hay prórroga: con ticks cada segundo, alarma a los 8 s', () => {
  const m = new SignalMonitor(now)
  live(m)
  for (t = 1000; t < 8000; t += 1000) m.tick()
  expect(m.state).toBe('en-directo')
  t = 8000
  m.tick()
  expect(m.state).toBe('sin-senal')
  expect(m.reason).toBe('sin-latido')
})

test('en sin señal no hay prórroga al reanudar', () => {
  const m = new SignalMonitor(now)
  live(m)
  m.beat('cam', notOk)
  t = 60000
  m.tick()
  expect(m.state).toBe('sin-senal')
  expect(m.reason).toBe('sin-latido')
})

test('cameraStopped: la cámara encontrada dice que no graba mientras se busca', () => {
  const m = new SignalMonitor(now)
  expect(m.cameraStopped).toBe(false)
  m.cameraJoined('cam')
  m.beat('cam', notOk)
  m.tick()
  expect(m.state).toBe('buscando')
  expect(m.cameraStopped).toBe(true)
  m.beat('cam', ok)
  expect(m.cameraStopped).toBe(false)
  // Fuera de "buscando" no cuenta: ahí lo dice el motivo de "sin señal".
  m.streamArrived('cam')
  m.beat('cam', notOk)
  live(m)
  m.beat('cam', notOk)
  expect(m.state).toBe('sin-senal')
  expect(m.cameraStopped).toBe(false)
})
