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

test('starts searching', () => {
  const m = new SignalMonitor(now)
  expect(m.state).toBe('searching')
  expect(m.reason).toBe(null)
})

test('live with camera, stream and beat', () => {
  const m = new SignalMonitor(now)
  live(m)
  expect(m.state).toBe('live')
  expect(m.reason).toBe(null)
  expect(m.cameraId).toBe('cam')
})

test('no stream, no live', () => {
  const m = new SignalMonitor(now)
  m.cameraJoined('cam')
  m.beat('cam', ok)
  m.tick()
  expect(m.state).toBe('searching')
})

test('no beats for 8 s', () => {
  const m = new SignalMonitor(now)
  live(m)
  t = 7999
  m.tick()
  expect(m.state).toBe('live')
  t = 8000
  m.tick()
  expect(m.state).toBe('no-signal')
  expect(m.reason).toBe('no-beat')
})

test('the camera reports it is not streaming', () => {
  const m = new SignalMonitor(now)
  live(m)
  m.beat('cam', notOk)
  m.tick()
  expect(m.state).toBe('no-signal')
  expect(m.reason).toBe('camera-stopped')
})

test('the camera leaves', () => {
  const m = new SignalMonitor(now)
  live(m)
  m.peerLeft('cam')
  expect(m.state).toBe('no-signal')
  expect(m.reason).toBe('camera-left')
  expect(m.cameraId).toBe(null)
})

test('recovers when the beats come back', () => {
  const m = new SignalMonitor(now)
  live(m)
  t = 7999
  m.tick()
  t = 8000
  m.tick()
  expect(m.reason).toBe('no-beat')
  t = 20000
  m.beat('cam', ok)
  m.tick()
  expect(m.state).toBe('live')
  expect(m.reason).toBe(null)
})

test('after the camera leaves a new stream is needed', () => {
  const m = new SignalMonitor(now)
  live(m)
  m.peerLeft('cam')
  m.cameraJoined('cam2')
  m.beat('cam2', ok)
  m.tick()
  expect(m.state).toBe('no-signal')
  expect(m.streamArrived('cam2')).toBe(true)
  m.tick()
  expect(m.state).toBe('live')
  expect(m.cameraId).toBe('cam2')
})

test('ignores a second camera', () => {
  const m = new SignalMonitor(now)
  live(m)
  m.cameraJoined('otra')
  expect(m.streamArrived('otra')).toBe(false)
  m.beat('otra', notOk)
  m.tick()
  expect(m.state).toBe('live')
  expect(m.cameraId).toBe('cam')
})

test('a viewer leaving has no effect', () => {
  const m = new SignalMonitor(now)
  live(m)
  m.peerLeft('visor')
  expect(m.state).toBe('live')
})

test('long search', () => {
  const m = new SignalMonitor(now)
  t = 29999
  m.tick()
  expect(m.searchingTooLong).toBe(false)
  t = 30000
  m.tick()
  expect(m.searchingTooLong).toBe(true)
  expect(m.state).toBe('searching')
})

test('onChange only fires on changes', () => {
  const m = new SignalMonitor(now)
  const calls: unknown[] = []
  m.onChange((state, reason) => calls.push([state, reason]))
  live(m)
  m.tick()
  m.tick()
  m.tick()
  expect(calls).toEqual([['live', null]])
})

// Sequences the plan's list doesn't cover.

test('searching never turns into no signal', () => {
  const m = new SignalMonitor(now)
  m.cameraJoined('cam')
  m.beat('cam', notOk)
  m.tick()
  t = 60000
  m.tick()
  m.peerLeft('cam')
  expect(m.state).toBe('searching')
  expect(m.cameraId).toBe(null)
  expect(m.searchingTooLong).toBe(true)
})

test('a beat before the hello does not count', () => {
  const m = new SignalMonitor(now)
  m.beat('cam', ok)
  m.cameraJoined('cam')
  m.streamArrived('cam')
  m.tick()
  expect(m.state).toBe('searching')
  t = 2000
  m.beat('cam', ok)
  expect(m.state).toBe('live')
})

test('a stream that arrives before the hello counts once it says hello', () => {
  const m = new SignalMonitor(now)
  expect(m.streamArrived('cam')).toBe(false) // not the chosen camera yet
  m.cameraJoined('cam')
  m.beat('cam', ok)
  expect(m.state).toBe('live')
})

test('with two cameras, if the chosen one leaves, no signal and then the other', () => {
  const m = new SignalMonitor(now)
  live(m)
  m.cameraJoined('otra')
  m.streamArrived('otra')
  m.beat('otra', ok)
  m.peerLeft('cam')
  expect(m.state).toBe('no-signal')
  expect(m.reason).toBe('camera-left')
  expect(m.cameraId).toBe('otra')
  t = 2000
  m.beat('otra', ok)
  expect(m.state).toBe('live')
})

test('the reason updates within no signal and reports the change', () => {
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
  expect(m.reason).toBe('camera-stopped')
  expect(calls).toEqual([
    ['live', null],
    ['no-signal', 'no-beat'],
    ['no-signal', 'camera-stopped'],
  ])
})

test('a repeated hello from the chosen camera resets nothing', () => {
  const m = new SignalMonitor(now)
  live(m)
  m.cameraJoined('cam')
  m.tick()
  expect(m.state).toBe('live')
})

// When the page resumes after being frozen (iPhone locked), queued beats may arrive after the first
// tick(): a grace period, only once, until the next beat.

test('resuming after a freeze with queued beats does not alarm', () => {
  const m = new SignalMonitor(now)
  live(m)
  t = 60000
  m.tick()
  expect(m.state).toBe('live')
  m.beat('cam', ok)
  m.tick()
  expect(m.state).toBe('live')
})

test('resuming without beats alarms when the grace period runs out', () => {
  const m = new SignalMonitor(now)
  live(m)
  t = 60000
  m.tick()
  expect(m.state).toBe('live')
  t = 64999
  m.tick()
  expect(m.state).toBe('live')
  t = 65000
  m.tick()
  expect(m.state).toBe('no-signal')
  expect(m.reason).toBe('no-beat')
})

test('widely spaced ticks without beats do not postpone indefinitely', () => {
  const m = new SignalMonitor(now)
  live(m)
  t = 60000
  m.tick()
  expect(m.state).toBe('live')
  t = 120000
  m.tick()
  expect(m.state).toBe('no-signal')
  expect(m.reason).toBe('no-beat')
})

test('the grace period is re-armed by a beat', () => {
  const m = new SignalMonitor(now)
  live(m)
  t = 60000
  m.tick()
  m.beat('cam', ok)
  t = 120000
  m.tick()
  expect(m.state).toBe('live')
  t = 125000
  m.tick()
  expect(m.state).toBe('no-signal')
  expect(m.reason).toBe('no-beat')
})

test('the grace period does not delay the camera leaving', () => {
  const m = new SignalMonitor(now)
  live(m)
  t = 60000
  m.tick()
  m.peerLeft('cam')
  expect(m.state).toBe('no-signal')
  expect(m.reason).toBe('camera-left')
})

test('the grace period does not delay a camera-stopped beat', () => {
  const m = new SignalMonitor(now)
  live(m)
  t = 60000
  m.tick()
  m.beat('cam', notOk)
  m.tick()
  expect(m.state).toBe('no-signal')
  expect(m.reason).toBe('camera-stopped')
})

test('no resume, no grace period: with ticks every second, alarm at 8 s', () => {
  const m = new SignalMonitor(now)
  live(m)
  for (t = 1000; t < 8000; t += 1000) m.tick()
  expect(m.state).toBe('live')
  t = 8000
  m.tick()
  expect(m.state).toBe('no-signal')
  expect(m.reason).toBe('no-beat')
})

test('in no signal there is no grace period on resume', () => {
  const m = new SignalMonitor(now)
  live(m)
  m.beat('cam', notOk)
  t = 60000
  m.tick()
  expect(m.state).toBe('no-signal')
  expect(m.reason).toBe('no-beat')
})

test('cameraStopped: the camera found says it is not streaming while searching', () => {
  const m = new SignalMonitor(now)
  expect(m.cameraStopped).toBe(false)
  m.cameraJoined('cam')
  m.beat('cam', notOk)
  m.tick()
  expect(m.state).toBe('searching')
  expect(m.cameraStopped).toBe(true)
  m.beat('cam', ok)
  expect(m.cameraStopped).toBe(false)
  // Outside "searching" it doesn't count: there the "no signal" reason says it.
  m.streamArrived('cam')
  m.beat('cam', notOk)
  live(m)
  m.beat('cam', notOk)
  expect(m.state).toBe('no-signal')
  expect(m.cameraStopped).toBe(false)
})
