// Bandeja del espectador bajo el vídeo: barras de sonido, modo noche y brillo.
// La pantalla la crea, le pasa el audio y los latidos de la cámara, y la suelta con dispose().

import { h } from '../screen'
import { T } from '../texts'
import { icon } from '../ui/icons'
import { BRIGHTNESS_MAX, BRIGHTNESS_MIN, HISTORY_SLOTS, LevelHistory, attachMeter, parseBrightness, videoFilter } from './meter'
import { NightBoost, NightView } from './nightview'

const BRIGHTNESS_KEY = 'bm.brillo'
const BRIGHTNESS_STEP = 10
const NIGHT_BRIGHTNESS = 200 // al encenderse el modo noche, el brillo sube al menos hasta aquí (y vuelve al apagarse)
const BAR_FLOOR = 0.08 // una barra en silencio se ve como un punto, no desaparece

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

// `glow`: el elemento cuyo halo sigue el nivel de sonido (la tarjeta del vídeo, por `--lvl`).
export function createComforts(
  video: HTMLVideoElement,
  glow: HTMLElement,
  sendNight: (on: boolean) => void,
  now: () => number,
): Comforts {
  const bars = Array.from({ length: HISTORY_SLOTS }, () => h('i'))
  const meter = h('div', { className: 'bars' }, ...bars)
  meter.setAttribute('role', 'meter')
  meter.setAttribute('aria-label', T['nivel de ruido'])
  meter.setAttribute('aria-valuemin', '0')
  meter.setAttribute('aria-valuemax', '100')
  meter.setAttribute('aria-valuenow', '0')
  const caption = h('span', { className: 'sound-cap', textContent: T['sonido'] })
  caption.setAttribute('aria-hidden', 'true') // el medidor ya lleva su nombre

  const slider = h('input', {
    type: 'range',
    min: String(BRIGHTNESS_MIN),
    max: String(BRIGHTNESS_MAX),
    step: String(BRIGHTNESS_STEP),
  })
  slider.setAttribute('aria-label', T['brillo'])
  slider.value = String(parseBrightness(readStored()))

  const nightButton = h('button', { type: 'button', className: 'switch' }, h('span', { className: 'switch-knob' }, icon('moon')), T['botón noche'])
  const nightLabel = h('p', { className: 'night-label' })
  const nightWarn = h('p', { className: 'tray-warn', textContent: T['noche no admitido'], hidden: true })

  const el = h(
    'div',
    { className: 'tray viewer-tray' },
    h('div', { className: 'sound' }, caption, meter),
    h('div', { className: 'tray-row' }, nightButton, h('label', { className: 'bright' }, icon('sun'), slider)),
    nightLabel,
    nightWarn,
  )

  const view = new NightView(now)
  const boost = new NightBoost(NIGHT_BRIGHTNESS)
  let levels = new LevelHistory(HISTORY_SLOTS)
  let source: { ctx: AudioContext; stream: MediaStream; detach: () => void } | null = null

  // Las barras solo cambian de escala (transform); el halo, solo de opacidad (por `--lvl`).
  const showLevels = (current: number, recent: readonly number[]) => {
    recent.forEach((value, i) => {
      const bar = bars[i]
      bar.dataset.level = value.toFixed(2)
      bar.style.transform = `scaleY(${Math.max(BAR_FLOOR, value).toFixed(3)})`
    })
    meter.setAttribute('aria-valuenow', String(Math.round(current * 100)))
    glow.style.setProperty('--lvl', current.toFixed(3))
  }

  const brightness = () => parseBrightness(slider.value)

  let shownNight = false
  const render = () => {
    video.style.filter = videoFilter(brightness(), view.on)
    if (view.on !== shownNight) {
      // Fundido al cambiar el modo noche: se reinicia la animación de la imagen.
      shownNight = view.on
      video.classList.remove('night-fade')
      void video.offsetWidth
      video.classList.add('night-fade')
    }
    nightButton.setAttribute('aria-pressed', String(view.on))
    nightLabel.textContent = T[view.on ? 'noche activado' : 'noche desactivado']
    nightWarn.hidden = !view.unsupported
  }

  // El modo noche terminó (o la cámara cambió): el brillo vuelve al de antes de subirlo, si se subió aquí.
  // Solo se mueve el control: lo guardado es siempre lo último que eligió el usuario.
  const unboost = () => {
    const before = boost.end()
    if (before !== null) slider.value = String(before)
  }

  // Solo lo que elige el usuario se guarda.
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
    levels = new LevelHistory(HISTORY_SLOTS) // el sonido de otro stream no cuenta
    showLevels(0, bars.map(() => 0))
  }

  showLevels(0, bars.map(() => 0))

  return {
    el,
    listen(ctx, stream) {
      if (source && source.ctx === ctx && source.stream === stream) return
      detach()
      if (!ctx || !stream || stream.getAudioTracks().length === 0) return
      try {
        const off = attachMeter(ctx, stream, (value) => showLevels(value, levels.push(value, now())))
        source = { ctx, stream, detach: off }
      } catch (err) {
        // Sin barras de sonido, pero el sonido sigue por el <audio>.
        console.warn('No se pudo medir el nivel de ruido', err)
      }
    },
    nightBeat(night) {
      // El brillo sube solo cuando se confirma lo que pidió este espectador, una vez: si lo encendió
      // otro, o en los latidos siguientes, se respeta lo que haya puesto aquí. No se guarda: al apagarse
      // el modo noche (lo apague quien lo apague) vuelve al de antes.
      const mine = view.beat(night)
      if (night && mine) slider.value = String(boost.raise(brightness()))
      if (!night) unboost()
      render()
    },
    resetNight() {
      view.reset()
      unboost()
      render()
    },
    render,
    dispose() {
      detach()
      video.style.filter = ''
    },
  }
}
