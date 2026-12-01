// Alarma de "sin señal": pitidos de 880 Hz, 300 ms de sonido y 300 ms de silencio, en bucle hasta stop().
// Todo va con el reloj del AudioContext, no con temporizadores (Safari los frena con la pantalla bloqueada):
// un oscilador continuo pasa por una ganancia que abre y cierra una envolvente en bucle.

const FREQUENCY_HZ = 880
const BEEP_S = 0.3
const GAP_S = 0.3
const GAIN = 0.6
const RAMP_S = 0.005 // subida y bajada cortas para que el pitido no haga clic

export type Alarm = { start(): void; stop(): void; readonly sounding: boolean }

// Un ciclo de la envolvente: GAIN durante el pitido, 0 en el silencio.
function envelope(ctx: AudioContext): AudioBuffer {
  const rate = ctx.sampleRate
  const buffer = ctx.createBuffer(1, Math.round((BEEP_S + GAP_S) * rate), rate)
  const data = buffer.getChannelData(0)
  const beep = Math.round(BEEP_S * rate)
  const ramp = Math.max(1, Math.round(RAMP_S * rate))
  for (let i = 0; i < beep; i++) data[i] = GAIN * Math.min(1, i / ramp, (beep - i) / ramp)
  return buffer
}

export function createAlarm(ctx: AudioContext): Alarm {
  let nodes: { osc: OscillatorNode; gate: AudioBufferSourceNode; gain: GainNode } | null = null
  let buffer: AudioBuffer | null = null

  return {
    start() {
      if (nodes) return
      // Sin toque reciente el contexto puede estar suspendido; se intenta, y si no se puede, el aviso
      // en pantalla sigue (lo pone quien llama, no depende de esto).
      if (ctx.state !== 'running') ctx.resume().catch((err: unknown) => console.warn('No se pudo reanudar el audio', err))
      buffer ??= envelope(ctx)
      const osc = ctx.createOscillator()
      osc.frequency.value = FREQUENCY_HZ
      const gain = ctx.createGain()
      gain.gain.value = 0 // la envolvente se suma a este valor
      const gate = ctx.createBufferSource()
      gate.buffer = buffer
      gate.loop = true
      osc.connect(gain)
      gate.connect(gain.gain)
      gain.connect(ctx.destination)
      const at = ctx.currentTime
      osc.start(at)
      gate.start(at)
      nodes = { osc, gate, gain }
    },
    stop() {
      if (!nodes) return
      const { osc, gate, gain } = nodes
      nodes = null
      for (const source of [osc, gate]) {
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
