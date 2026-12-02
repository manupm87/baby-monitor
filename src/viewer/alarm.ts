// Alarma de "sin señal": un timbre amable de dos notas (660 Hz y luego 880 Hz) cada 4 s, en bucle hasta
// stop(). El primero suena al momento.
// Todo va con el reloj del AudioContext, no con temporizadores (Safari los frena con la pantalla bloqueada):
// un solo oscilador senoidal, que suena justo mientras la alarma está puesta, pasa por una ganancia que
// abre y cierra una envolvente en bucle; otro búfer en bucle, arrancado en el mismo instante, le sube el
// tono para la segunda nota por su `frequency`. Así ganancia y tono siguen a la par. El oscilador ya va
// a NOTE1_HZ por sí mismo: si un navegador no aplicara ese segundo búfer, la alarma sonaría igual, con
// las dos notas en el mismo tono (nunca en silencio).

export const CYCLE_S = 4
export const NOTE1_HZ = 660
export const NOTE1_S = 0.18
export const GAP_S = 0.06 // silencio entre las dos notas
export const NOTE2_HZ = 880
export const NOTE2_S = 0.3
export const PEAK_GAIN = 0.35
export const ATTACK_S = 0.02 // subida suave al principio de cada nota; luego baja suave hasta 0

export type Alarm = { start(): void; stop(): void; readonly sounding: boolean }

const samples = (seconds: number, rate: number) => Math.round(seconds * rate)

// Las dos notas dentro de un ciclo: [primera muestra, muestra siguiente a la última].
function notes(rate: number): [number, number][] {
  const end1 = samples(NOTE1_S, rate)
  const start2 = samples(NOTE1_S + GAP_S, rate)
  return [
    [0, end1],
    [start2, start2 + samples(NOTE2_S, rate)],
  ]
}

// Un ciclo de la ganancia: cada nota sube de 0 a PEAK_GAIN en ATTACK_S y baja hasta 0 en lo que le queda
// (en curva, sin borde); fuera de las notas, 0.
export function gateSamples(rate: number): Float32Array {
  const data = new Float32Array(samples(CYCLE_S, rate))
  const attack = Math.max(1, samples(ATTACK_S, rate))
  for (const [start, end] of notes(rate)) {
    const last = end - 1 - start // la última muestra de la nota vale 0
    for (let i = 0; i <= last; i++) {
      const fall = Math.max(0, (i - attack) / (last - attack)) // de 0 a 1 tras la subida
      data[start + i] = i < attack ? (PEAK_GAIN * i) / attack : PEAK_GAIN * (1 - fall) ** 2
    }
  }
  return data
}

// Un ciclo del tono, en Hz: NOTE1_HZ hasta el final de la primera nota y NOTE2_HZ desde ahí (el cambio cae
// en el silencio entre notas, y la vuelta a NOTE1_HZ, en el del final del ciclo).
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
      // Sin toque reciente el contexto puede estar suspendido; se intenta, y si no se puede, el aviso
      // en pantalla sigue (lo pone quien llama, no depende de esto).
      if (ctx.state !== 'running') ctx.resume().catch((err: unknown) => console.warn('No se pudo reanudar el audio', err))
      // El búfer del tono lleva lo que hay que sumar a NOTE1_HZ en cada momento (0 o la diferencia).
      buffers ??= {
        gate: buffer(ctx, gateSamples(ctx.sampleRate)),
        pitch: buffer(ctx, pitchSamples(ctx.sampleRate).map((hz) => hz - NOTE1_HZ)),
      }
      const osc = ctx.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = NOTE1_HZ // el búfer del tono se suma a este valor
      const gain = ctx.createGain()
      gain.gain.value = 0 // la envolvente se suma a este valor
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
          // ya parado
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
