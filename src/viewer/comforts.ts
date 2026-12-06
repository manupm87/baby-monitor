// The viewer's tray under the video: sound bars, night mode and brightness.
// The screen creates it, feeds it the audio and the camera's beats, and releases it with dispose().

import { h } from '../screen'
import { readMigrating } from '../storage'
import { T } from '../texts'
import { icon } from '../ui/icons'
import { BRIGHTNESS_MAX, BRIGHTNESS_MIN, HISTORY_SLOTS, LevelHistory, attachMeter, parseBrightness, videoFilter } from './meter'
import { NightBoost, NightView } from './nightview'

const BRIGHTNESS_KEY = 'bm.brightness'
// Where earlier versions stored it: read as a fallback and moved to BRIGHTNESS_KEY.
const LEGACY_BRIGHTNESS_KEY = 'bm.brillo'
const BRIGHTNESS_STEP = 10
const NIGHT_BRIGHTNESS = 200 // when night mode turns on, brightness rises at least to here (and returns when it turns off)
const BAR_FLOOR = 0.08 // a silent bar shows as a dot, it doesn't disappear

export type Comforts = {
  readonly el: HTMLElement
  // Measures `stream` with `ctx` (both are needed). Repeating the same pair does nothing.
  listen(ctx: AudioContext | null, stream: MediaStream | null): void
  // `night` from the chosen camera's last beat.
  nightBeat(night: boolean): void
  // The chosen camera changed or left: night mode off until its first beat.
  resetNight(): void
  render(): void
  dispose(): void
}

const readStored = (): string | null => {
  try {
    return readMigrating(localStorage, BRIGHTNESS_KEY, LEGACY_BRIGHTNESS_KEY)
  } catch {
    return null // private mode or storage blocked
  }
}

const store = (value: number) => {
  try {
    localStorage.setItem(BRIGHTNESS_KEY, String(value))
    localStorage.removeItem(LEGACY_BRIGHTNESS_KEY)
  } catch {
    // not remembered, but it works
  }
}

// `glow`: the element whose halo follows the sound level (the video card, through `--lvl`).
export function createComforts(
  video: HTMLVideoElement,
  glow: HTMLElement,
  sendNight: (on: boolean) => void,
  now: () => number,
): Comforts {
  const bars = Array.from({ length: HISTORY_SLOTS }, () => h('i'))
  const meter = h('div', { className: 'bars' }, ...bars)
  meter.setAttribute('role', 'meter')
  meter.setAttribute('aria-label', T['noise level'])
  meter.setAttribute('aria-valuemin', '0')
  meter.setAttribute('aria-valuemax', '100')
  meter.setAttribute('aria-valuenow', '0')
  const caption = h('span', { className: 'sound-cap', textContent: T['sound'] })
  caption.setAttribute('aria-hidden', 'true') // the meter already carries its name

  const slider = h('input', {
    type: 'range',
    min: String(BRIGHTNESS_MIN),
    max: String(BRIGHTNESS_MAX),
    step: String(BRIGHTNESS_STEP),
  })
  slider.setAttribute('aria-label', T['brightness'])
  slider.value = String(parseBrightness(readStored()))

  const nightButton = h('button', { type: 'button', className: 'switch' }, h('span', { className: 'switch-knob' }, icon('moon')), T['night button'])
  const nightLabel = h('p', { className: 'night-label' })
  const nightWarn = h('p', { className: 'tray-warn', textContent: T['night unsupported'], hidden: true })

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

  // The bars only change scale (transform); the halo, only opacity (through `--lvl`).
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
      // Fade when night mode changes: the image animation is restarted.
      shownNight = view.on
      video.classList.remove('night-fade')
      void video.offsetWidth
      video.classList.add('night-fade')
    }
    nightButton.setAttribute('aria-pressed', String(view.on))
    nightLabel.textContent = T[view.on ? 'night on' : 'night off']
    nightWarn.hidden = !view.unsupported
  }

  // Night mode ended (or the camera changed): brightness returns to what it was before being raised, if it
  // was raised here. Only the control moves: what is stored is always the user's last choice.
  const unboost = () => {
    const before = boost.end()
    if (before !== null) slider.value = String(before)
  }

  // Only what the user chooses is stored.
  slider.addEventListener('input', () => {
    store(brightness())
    render()
  })

  // Never assumes it worked: what is shown is decided by the beats.
  nightButton.onclick = () => {
    sendNight(view.ask())
    render()
  }

  const detach = () => {
    source?.detach()
    source = null
    levels = new LevelHistory(HISTORY_SLOTS) // another stream's sound doesn't count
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
        // No sound bars, but the sound still plays through the <audio>.
        console.warn('Could not measure the noise level', err)
      }
    },
    nightBeat(night) {
      // Brightness rises only when what this viewer asked for is confirmed, once: if someone else turned
      // it on, or on later beats, whatever is set here is respected. It isn't stored: when night mode turns
      // off (whoever turns it off) it returns to the previous value.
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
