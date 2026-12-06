// "No signal" alarm: a gentle two-note chime (660 Hz then 880 Hz) every 4 s, looping until stop(). The
// first one sounds immediately.
// Everything runs on the AudioContext clock, not on timers (Safari throttles them with the screen locked):
// a single sine oscillator, sounding exactly while the alarm is on, goes through a gain that a looping
// envelope opens and closes; another looping buffer, started at the same instant, raises its pitch for
// the second note through its `frequency`. That way gain and pitch stay in step. The oscillator is already
// at NOTE1_HZ on its own: if a browser didn't apply that second buffer, the alarm would still sound, with
// both notes at the same pitch (never silent).

export const CYCLE_S = 4
export const NOTE1_HZ = 660
export const NOTE1_S = 0.18
export const GAP_S = 0.06 // silence between the two notes
export const NOTE2_HZ = 880
export const NOTE2_S = 0.3
export const PEAK_GAIN = 0.35
export const ATTACK_S = 0.02 // gentle rise at the start of each note; then a gentle fall to 0

export type Alarm = { start(): void; stop(): void; readonly sounding: boolean }

const samples = (seconds: number, rate: number) => Math.round(seconds * rate)

// The two notes within a cycle: [first sample, sample after the last].
function notes(rate: number): [number, number][] {
  const end1 = samples(NOTE1_S, rate)
  const start2 = samples(NOTE1_S + GAP_S, rate)
  return [
    [0, end1],
    [start2, start2 + samples(NOTE2_S, rate)],
  ]
}

// One cycle of the gain: each note rises from 0 to PEAK_GAIN in ATTACK_S and falls to 0 over the rest
// (curved, no edge); outside the notes, 0.
export function gateSamples(rate: number): Float32Array {
  const data = new Float32Array(samples(CYCLE_S, rate))
  const attack = Math.max(1, samples(ATTACK_S, rate))
  for (const [start, end] of notes(rate)) {
    const last = end - 1 - start // the note's last sample is 0
    for (let i = 0; i <= last; i++) {
      const fall = Math.max(0, (i - attack) / (last - attack)) // from 0 to 1 after the rise
      data[start + i] = i < attack ? (PEAK_GAIN * i) / attack : PEAK_GAIN * (1 - fall) ** 2
    }
  }
  return data
}

// One cycle of the pitch, in Hz: NOTE1_HZ until the end of the first note and NOTE2_HZ from there (the
// change falls in the silence between notes, and the return to NOTE1_HZ in the one at the end of the cycle).
export function pitchSamples(rate: number): Float32Array {
  const data = new Float32Array(samples(CYCLE_S, rate)).fill(NOTE2_HZ)
  data.fill(NOTE1_HZ, 0, notes(rate)[0][1])
  return data
}

function buffer(ctx: AudioContext, data: Float32Array): AudioBuffer {
  const out = ctx.createBuffer(1, data.length, ctx.sampleRate)
  out.getChannelData(0).set(data)
  return out
}

export function createAlarm(ctx: AudioContext): Alarm {
  let nodes: { osc: OscillatorNode; gate: AudioBufferSourceNode; pitch: AudioBufferSourceNode; gain: GainNode } | null = null
  let buffers: { gate: AudioBuffer; pitch: AudioBuffer } | null = null

  const loop = (data: AudioBuffer) => {
    const source = ctx.createBufferSource()
    source.buffer = data
    source.loop = true
    return source
  }

  return {
    start() {
      if (nodes) return
      // Without a recent tap the context may be suspended; it is tried, and if it can't be, the on-screen
      // alert stays (the caller sets it; it doesn't depend on this).
      if (ctx.state !== 'running') ctx.resume().catch((err: unknown) => console.warn('Could not resume audio', err))
      // The pitch buffer holds what to add to NOTE1_HZ at each moment (0 or the difference).
      buffers ??= {
        gate: buffer(ctx, gateSamples(ctx.sampleRate)),
        pitch: buffer(ctx, pitchSamples(ctx.sampleRate).map((hz) => hz - NOTE1_HZ)),
      }
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = NOTE1_HZ // the pitch buffer is added to this value
      const gain = ctx.createGain()
      gain.gain.value = 0 // the envelope is added to this value
      const gate = loop(buffers.gate)
      const pitch = loop(buffers.pitch)
      osc.connect(gain)
      gate.connect(gain.gain)
      pitch.connect(osc.frequency)
      gain.connect(ctx.destination)
      const at = ctx.currentTime
      osc.start(at)
      gate.start(at)
      pitch.start(at)
      nodes = { osc, gate, pitch, gain }
    },
    stop() {
      if (!nodes) return
      const { osc, gate, pitch, gain } = nodes
      nodes = null
      for (const source of [osc, gate, pitch]) {
        try {
          source.stop()
        } catch {
          // already stopped
        }
        source.disconnect()
      }
      gain.disconnect()
    },
    get sounding() {
      return nodes !== null
    },
  }
}
