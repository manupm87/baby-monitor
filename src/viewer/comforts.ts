// Controles del espectador bajo el vídeo: nivel de ruido, brillo y modo noche.
// La pantalla los crea, les pasa el audio y los latidos de la cámara, y los suelta con dispose().

import { h } from '../screen'
import { T } from '../texts'
import { BRIGHTNESS_MAX, BRIGHTNESS_MIN, PeakHold, attachMeter, parseBrightness, videoFilter } from './meter'
import { NightView } from './nightview'

const BRIGHTNESS_KEY = 'bm.brillo'
const BRIGHTNESS_STEP = 10
const NIGHT_BRIGHTNESS = 200 // al encenderse el modo noche, el brillo sube al menos hasta aquí

export type Comforts = {
  readonly el: HTMLElement
  // Mide `stream` con `ctx` (los dos hacen falta). Repetir la misma pareja no hace nada.
  listen(ctx: AudioContext | null, stream: MediaStream | null): void
  // `night` del último latido de la cámara elegida.
  nightBeat(night: boolean): void
  // La cámara elegida cambió o se fue: modo noche apagado hasta su primer latido.
  resetNight(): void
  render(): void
  dispose(): void
}

const readStored = (): string | null => {
  try {
    return localStorage.getItem(BRIGHTNESS_KEY)
  } catch {
    return null // modo privado o almacenamiento bloqueado
  }
}

const store = (value: number) => {
  try {
    localStorage.setItem(BRIGHTNESS_KEY, String(value))
  } catch {
    // no se recuerda, pero funciona
  }
}

export function createComforts(video: HTMLVideoElement, sendNight: (on: boolean) => void, now: () => number): Comforts {
  const level = h('div', { className: 'meter-level' })
  const peakMark = h('div', { className: 'meter-peak' })
  const bar = h('div', { className: 'meter' }, level, peakMark)
  bar.setAttribute('role', 'meter')
  bar.setAttribute('aria-label', T['nivel de ruido'])
  bar.setAttribute('aria-valuemin', '0')
  bar.setAttribute('aria-valuemax', '100')
  bar.setAttribute('aria-valuenow', '0')

  const slider = h('input', {
    type: 'range',
    min: String(BRIGHTNESS_MIN),
    max: String(BRIGHTNESS_MAX),
    step: String(BRIGHTNESS_STEP),
  })
  slider.value = String(parseBrightness(readStored()))

  const nightButton = h('button', { type: 'button', textContent: T['botón noche'] })
  const nightLabel = h('p', { className: 'night-label' })
  const nightWarn = h('p', { className: 'warn', textContent: T['noche no admitido'], hidden: true })

  const el = h(
    'div',
    { className: 'comforts' },
    h('p', { className: 'meter-title', textContent: T['nivel de ruido'] }),
    bar,
    h('label', { className: 'brightness' }, T['brillo'], slider),
    nightButton,
    nightLabel,
    nightWarn,
  )

  const view = new NightView(now)
  let peak = new PeakHold()
  let source: { ctx: AudioContext; stream: MediaStream; detach: () => void } | null = null

  const showLevel = (value: number, top: number) => {
    level.style.width = `${Math.round(value * 100)}%`
    peakMark.style.left = `${Math.round(top * 100)}%`
    bar.setAttribute('aria-valuenow', String(Math.round(value * 100)))
  }

  const brightness = () => parseBrightness(slider.value)

  const render = () => {
    video.style.filter = videoFilter(brightness(), view.on)
    nightButton.setAttribute('aria-pressed', String(view.on))
    nightLabel.textContent = T[view.on ? 'noche activado' : 'noche desactivado']
    nightWarn.hidden = !view.unsupported
  }

  slider.addEventListener('input', () => {
    store(brightness())
    render()
  })

  // Nunca da por hecho que funcionó: lo que se ve lo deciden los latidos.
  nightButton.onclick = () => {
    sendNight(view.ask())
    render()
  }

  const detach = () => {
    source?.detach()
    source = null
    peak = new PeakHold() // el pico de otro stream no cuenta
    showLevel(0, 0)
  }

  return {
    el,
    listen(ctx, stream) {
      if (source && source.ctx === ctx && source.stream === stream) return
      detach()
      if (!ctx || !stream || stream.getAudioTracks().length === 0) return
      try {
        const off = attachMeter(ctx, stream, (value) => showLevel(value, peak.push(value, now())))
        source = { ctx, stream, detach: off }
      } catch (err) {
        // Sin barra de ruido, pero el sonido sigue por el <audio>.
        console.warn('No se pudo medir el nivel de ruido', err)
      }
    },
    nightBeat(night) {
      // El brillo sube solo cuando se confirma lo que pidió este espectador, una vez: si lo encendió
      // otro, o en los latidos siguientes, se respeta lo que haya puesto aquí.
      const mine = view.beat(night)
      if (night && mine && brightness() < NIGHT_BRIGHTNESS) {
        slider.value = String(NIGHT_BRIGHTNESS)
        store(NIGHT_BRIGHTNESS)
      }
      render()
    },
    resetNight() {
      view.reset()
      render()
    },
    render,
    dispose() {
      detach()
      video.style.filter = ''
    },
  }
}
