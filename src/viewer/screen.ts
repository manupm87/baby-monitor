import { WakeKeeper } from '../wakelock'
import { describeRoute, routeBadge, type Route } from '../diag'
import { joinHouse, type Link } from '../link'
import { h, screenHeading, setText, type Screen } from '../screen'
import { T, errorText, fill } from '../texts'
import { icon } from '../ui/icons'
import { createAlarm, type Alarm } from './alarm'
import { createComforts } from './comforts'
import { SignalMonitor, type SignalState } from './monitor'
import { AlarmLatch, AudioWatch, liveStatus } from './status'

const DIAG_EVERY_MS = 3000
const TICK_MS = 1000
const SESSION_ACTIONS = ['play', 'pause'] as const
const FULL_CONTROLS_MS = 3000 // in full screen, the controls go away after this long without a tap

// The connection `stream` arrives through (other viewers may be connected), or none.
function connectionFor(link: Link, stream: MediaStream): RTCPeerConnection | undefined {
  const tracks = stream.getTracks()
  return link.connections().find((pc) => pc.getReceivers().some((r) => tracks.includes(r.track)))
}

const warn = (what: string) => (err: unknown) => console.warn(what, err)

// The viewer screen (what is drawn; what is decided lives in status.ts and monitor.ts):
// - the video card (`.feed`), with the aspect ratio of the incoming video and a halo that follows the
//   sound; on top, back, the status pill and the network pill; in its slot, the rings while there is no
//   image and the round "Tap to view" button;
// - notices in cards under the video, and the tray (sound, night mode, brightness, the "Route: …" line);
// - the red alert: a single container with two states. Unsilenced it fills the whole screen and sits next
//   to the `.screen`, not inside it (its entrance uses `transform`, which would make the screen the
//   containing block of the fixed layer); silenced, it shrinks to a strip inside the video card;
// - full screen: the same card, with a class, fills the whole screen (the <video> isn't moved or created
//   again, so it doesn't stop). Inside the page because the iPhone has no full screen for elements, and
//   the native player's would cover the red layer; where the browser has it, it is also requested for
//   #app (which also holds the red layer). A red alert, losing the image or needing "Tap to view" end it.
export const mountViewer: Screen = (root, { code, go }) => {
  const back = h('button', { type: 'button', className: 'round' }, icon('back'))
  back.setAttribute('aria-label', T['back'])
  // The only element with the status text (the tests look it up by `.status`).
  const statusDot = h('span', { className: 'dot' })
  const statusText = h('span', {})
  const status = h('p', { className: 'pill status', hidden: true }, statusDot, statusText)
  status.setAttribute('role', 'status')
  const netText = h('span', {})
  const net = h('button', { type: 'button', className: 'pill net', hidden: true }, icon('shield'), netText)
  const diag = h('p', { className: 'diag', id: 'viewer-route', hidden: true })
  net.setAttribute('aria-controls', diag.id)
  net.setAttribute('aria-expanded', 'false')

  const tap = h('button', { type: 'button', className: 'tap' }, icon('eye'), h('span', { textContent: T['viewer start'] }))
  // Until the first tap, two lines: what the tap turns on (the sound and the alarm) and the notice that it
  // is an aid (whoever arrives through the QR doesn't see the home screen). They go away for good on the
  // tap (they don't come back with the button, nor in the red layer); if another tap is needed later, the
  // browser help shows on its own. Three lines don't fit well on the card of a narrow or landscape phone.
  const tapHelp = h('p', { className: 'tap-help', textContent: T['viewer start help'], hidden: true })
  const tapNote = h(
    'div',
    { className: 'tap-notes' },
    h('p', { className: 'tap-help', textContent: T['viewer start notice'] }),
    h('p', { className: 'tap-help tap-note', textContent: T['aid notice'] }),
  )
  const tapBox = h('div', { className: 'tap-box' }, tap, tapHelp, tapNote)
  const rings = h('div', { className: 'feed-wait' }, h('span', { className: 'ring' }), h('span', { className: 'ring' }), h('span', { className: 'ring' }), icon('moon'))
  rings.setAttribute('aria-hidden', 'true')

  const silence = h('button', { type: 'button', className: 'alarm-silence' }, icon('bell-off'), T['alarm button'])
  const lostReason = h('p', { className: 'alarm-reason' })
  const quiet = h('p', { className: 'alarm-quiet', hidden: true }, icon('bell-off'), T['alarm silenced'])
  const alarmIcon = h('div', { className: 'alarm-icon' }, icon('no-signal'))
  const lost = h(
    'div',
    { className: 'alarm', hidden: true },
    alarmIcon,
    h('div', { className: 'alarm-text' }, h('h2', { className: 'alarm-title', textContent: T['viewer no signal'] }), lostReason, quiet),
    silence,
  )
  lost.setAttribute('role', 'alert')

  const longSearch = h('p', { className: 'notice notice-warn', textContent: T['long search'], hidden: true })
  longSearch.setAttribute('role', 'status')
  const searchInfo = h('p', { className: 'notice notice-warn', hidden: true }) // the camera is there but isn't streaming (no alarm)
  searchInfo.setAttribute('role', 'status')
  const linkError = h('p', { className: 'notice notice-error', hidden: true })
  linkError.setAttribute('role', 'alert')
  // The image is muted; the sound plays through a separate <audio> with the same stream, which iOS lets
  // keep going with the screen locked. It only plays after a tap.
  const video = h('video', { defaultMuted: true, muted: true, playsInline: true, autoplay: true })
  const audio = h('audio', { autoplay: true })
  audio.setAttribute('playsinline', '')
  const expand = h('button', { type: 'button', className: 'round feed-expand', hidden: true }, icon('expand'))
  expand.setAttribute('aria-label', T['viewer full screen'])
  // Where "Back" was, which isn't shown in full screen: leaving the viewer takes two steps.
  const collapse = h('button', { type: 'button', className: 'round', hidden: true }, icon('collapse'))
  collapse.setAttribute('aria-label', T['viewer exit full screen'])
  // In full screen, the sound: a glow at the bottom that follows --lvl, like the halo.
  const glow = h('div', { className: 'feed-glow' })
  glow.setAttribute('aria-hidden', 'true')
  const feed = h('div', { className: 'feed' }, video, glow, rings, h('div', { className: 'feed-top' }, back, collapse, status, net), expand, tapBox)
  const comforts = createComforts(video, feed, (on) => link?.sendNight(on), () => performance.now())
  comforts.el.hidden = true
  comforts.el.append(diag)
  const stage = h('div', { className: 'viewer-stage' }, feed, longSearch, searchInfo, linkError)
  const screen = h('main', { className: 'screen viewer' }, screenHeading(T['viewer button']), stage, comforts.el, audio)
  root.append(screen)
  back.onclick = () => go('setup')

  // The "Route: …" line shows when the network pill is tapped, and on its own if the route leaves the
  // local network.
  let route: Route | null = null
  let routeOpen = false
  const paintRoute = () => {
    const key = route?.lanOnly === true ? 'diag lan' : route?.lanOnly === false ? 'diag no lan' : 'diag unverified'
    diag.textContent = route ? fill(T[key], { local: route.local, remote: route.remote }) : ''
    diag.classList.toggle('bad', route?.lanOnly === false)
    diag.hidden = !route || !(routeOpen || route.lanOnly === false)
    net.hidden = !route
    const badge = routeBadge(route?.lanOnly ?? null)
    netText.textContent = T[badge.key]
    net.className = `pill net pill-${badge.tone}`
    net.setAttribute('aria-expanded', String(!diag.hidden))
  }
  net.onclick = () => {
    routeOpen = !routeOpen
    paintRoute()
  }

  let stopped = false
  const listeners = new AbortController()
  const timers: ReturnType<typeof setInterval>[] = []
  let link: Link | null = null
  let monitor: SignalMonitor | null = null // from the first tap
  // Every stream received, by peer: the camera's may arrive before its hello.
  const streams = new Map<string, MediaStream>()
  let shown: MediaStream | null = null // the one in the <video> and the <audio>: always the chosen camera's
  let started = false // the <audio>'s play() with `shown` resolved at some point (a later pause is the system's)
  let blocked = false // the <audio>'s play() with `shown` rejected: a tap is needed
  // Audible now: only after a resolved play() or the `playing` event (and not paused at that moment); stops
  // being audible on any `pause` and when the stream changes. Not taken from `audio.paused`: play() sets it
  // to false right away even if it then doesn't play.
  let audible = false
  const watch = new AudioWatch(() => performance.now()) // how long it has been inaudible
  let ctx: AudioContext | null = null
  let alarm: Alarm | null = null
  const latch = new AlarmLatch() // sounds for every new red reason until silenced
  let nightCamera: string | null = null // the camera the displayed night mode refers to

  // "Live" only when it is actually audible; if the browser prevents it (iOS without a tap), the button
  // comes back so a tap retries it. A late answer (after unmounting or with another stream already set)
  // doesn't touch the screen. The video is muted: its play() decides nothing (if a stream change
  // interrupts it, the next one tries again).
  const playStream = (p: MediaStream) => {
    audio.play().then(
      () => {
        if (stopped || shown !== p) return
        started = true
        if (!audio.paused) setAudible(true)
        render()
      },
      () => {
        if (stopped || shown !== p) return
        blocked = true
        render()
      },
    )
    video.play().catch(() => {})
  }

  const setAudible = (on: boolean) => {
    audible = on
    watch.audible(on)
    if (on) blocked = false // audible: a rejection of another play() no longer asks for a tap
  }

  // The alarm sounds while there is a red alert, unless its reason has been silenced; a new reason sounds
  // again. start() does nothing if it is already sounding, and tries to resume the audio if the system
  // interrupted it (it may not be allowed: the on-screen alert shows anyway).
  const setAlarm = (reason: string | null) => {
    if (!latch.update(reason)) return alarm?.stop()
    try {
      alarm?.start()
    } catch (err) {
      console.warn('Could not sound the alarm', err)
    }
  }

  const updateDiag = async () => {
    const s = shown
    const pc = link && s ? connectionFor(link, s) : undefined
    const found = pc ? await describeRoute(pc) : null
    if (stopped || s !== shown) return // the camera changed in the meantime
    // "local network only" only if it can be seen; if the browser hides the addresses, "unverified".
    route = found
    paintRoute()
  }

  // ——— Full screen ———
  let fullView = false
  let controlsTimer: ReturnType<typeof setTimeout> | undefined
  // Shows the controls over the image and hides them after FULL_CONTROLS_MS.
  const showControls = () => {
    feed.classList.remove('controls-off')
    clearTimeout(controlsTimer)
    controlsTimer = setTimeout(() => feed.classList.add('controls-off'), FULL_CONTROLS_MS)
  }
  const enterFull = () => {
    if (fullView || stopped) return
    fullView = true
    feed.classList.add('feed-full')
    root.classList.add('full-view')
    back.hidden = expand.hidden = true
    collapse.hidden = false
    showControls()
    collapse.focus({ preventScroll: true })
    // Inside the tap. If it isn't allowed, never mind: the page's own is already on.
    if (typeof root.requestFullscreen === 'function' && !document.fullscreenElement) root.requestFullscreen().catch(() => {})
  }
  // It doesn't come back by itself: it has to be requested again.
  const exitFull = () => {
    if (!fullView) return
    fullView = false
    clearTimeout(controlsTimer)
    feed.classList.remove('feed-full', 'controls-off')
    root.classList.remove('full-view')
    back.hidden = false
    collapse.hidden = true
    if (document.fullscreenElement === root) document.exitFullscreen().catch(() => {})
  }

  const render = () => {
    const m = monitor
    if (stopped || !m) return
    if (m.cameraId !== nightCamera) {
      // Another camera (or none): its night mode will be told by its beats, not the previous one's.
      nightCamera = m.cameraId
      comforts.resetNight()
    }
    const want = (m.cameraId !== null && streams.get(m.cameraId)) || null
    if (want !== shown) {
      shown = want
      started = blocked = false
      audible = false
      watch.reset() // a new stream starts inaudible
      video.srcObject = want
      audio.srcObject = want
      // The route and the aspect ratio belonged to the previous stream: cleared right away (the new route
      // comes from the next diagnostic; the ratio, from the new video's `loadedmetadata`; without video, 3 / 4).
      route = null
      paintRoute()
      feed.style.removeProperty('--ar')
      if (want) playStream(want)
    }
    const sounding = !!shown && audible
    // Measured only with the <audio> playing: in Chrome, a source created when the remote stream arrives,
    // before playing it, stays silent forever.
    comforts.listen(ctx, sounding ? shown : null)
    comforts.el.hidden = !shown
    comforts.render()
    const view = liveStatus({
      state: m.state,
      reason: m.reason,
      hasStream: !!shown,
      started,
      audible: sounding,
      silentMs: watch.silentMs(),
      needsTap: blocked,
      searchingTooLong: m.searchingTooLong,
      cameraStopped: m.cameraStopped,
    })
    // Before drawing the alert: with the red layer, no image or "Tap to view", full screen ends.
    if (view.lost || !shown || view.tap) exitFull()
    expand.hidden = fullView || !shown || view.lost || view.tap
    setAlarm(view.alarm ? (view.reason ?? T['viewer no signal']) : null)
    root.classList.toggle('no-signal', view.lost)
    // Red alert: full screen until silenced (nothing behind it can be pressed); silenced, a strip over the
    // video. A new reason is no longer silenced (setAlarm) and it opens again.
    const full = view.lost && !latch.silenced
    const opening = full && !lost.classList.contains('alarm-full')
    lost.hidden = !view.lost
    lost.classList.toggle('alarm-full', full)
    lost.classList.toggle('alarm-banner', view.lost && latch.silenced)
    const lostHome = full ? root : feed
    if (view.lost && lost.parentElement !== lostHome) lostHome.append(lost)
    screen.inert = full
    lostReason.textContent = view.reason ?? ''
    silence.hidden = latch.silenced
    quiet.hidden = !latch.silenced
    tapBox.hidden = !view.tap
    // With the red layer open, the button goes in it: a tap to hear again doesn't wait for silencing.
    // With the strip, right under the card: on a short video, the strip would cover it.
    if (full) {
      if (tapBox.parentElement !== lost) lost.append(tapBox)
    } else if (view.lost) {
      if (feed.nextElementSibling !== tapBox) feed.after(tapBox)
    } else if (tapBox.parentElement !== feed) feed.append(tapBox)
    // When the layer opens, focus goes to "Silence alarm" (without scrolling anything); while open, it
    // isn't taken away.
    if (opening) silence.focus({ preventScroll: true })
    rings.hidden = !!shown || view.lost
    setText(statusText, view.status)
    status.hidden = !view.status
    statusDot.className = `dot ${view.status === T['viewer live'] ? 'dot-ok' : view.status === T['viewer searching'] ? 'dot-muted' : 'dot-warn'}`
    longSearch.hidden = !view.longSearch
    setText(searchInfo, view.info ?? '')
    searchInfo.hidden = view.info === null
    // A link error only matters while there is no live feed.
    linkError.hidden = !linkError.textContent || m.state === 'live'
  }

  // The state is checked at every chance the page gets to run: with the iPhone locked, timers are
  // throttled, but the link's events may keep arriving.
  const update = () => {
    if (stopped || !monitor) return
    monitor.tick()
    render()
  }

  // Every second, also in the background: if the system stopped the sound (a call, another app, Siri)
  // after it had played, play() is requested again (there was already a tap on this <audio>). The image is
  // muted and comes back without a tap. With the alarm sounding, its audio is resumed if possible.
  const keepPlaying = () => {
    if (stopped || !shown) return
    if (started && !audible) playStream(shown)
    else if (video.paused) video.play().catch(() => {})
    if (alarm?.sounding && ctx && ctx.state !== 'running') ctx.resume().catch(warn('Could not resume audio'))
  }

  // Back to live, an earlier link error no longer applies (and must not reappear in another loss).
  const onSignal = (state: SignalState) => {
    if (state === 'live') linkError.textContent = ''
  }

  // Safari's audio session. In "playback" the microphone can't be opened (getUserMedia fails with
  // InvalidStateError): on leaving this screen it is restored to how it was, or this same device couldn't
  // act as a camera without reloading the page.
  const audioSession = (navigator as { audioSession?: { type: string } }).audioSession
  let audioSessionBefore: string | null = null

  // Inside a tap: creates or resumes the alarm audio (iOS only lets it play that way).
  const unlockAudio = () => {
    try {
      // Safari: so that the iPhone's silent switch doesn't mute the alarm (if the browser allows it).
      if (audioSession) {
        audioSessionBefore ??= audioSession.type // to restore it on leaving
        audioSession.type = 'playback'
      }
      if (!ctx) {
        ctx = new AudioContext()
        alarm = createAlarm(ctx)
      }
      ctx.resume().catch(warn('Could not resume audio'))
      // A silent sound inside the tap finishes unlocking audio on iOS.
      const blip = ctx.createBufferSource()
      blip.buffer = ctx.createBuffer(1, 1, ctx.sampleRate)
      blip.connect(ctx.destination)
      blip.onended = () => blip.disconnect()
      blip.start()
    } catch (err) {
      // Without audio there are no beeps or noise bars, but the on-screen alert still works.
      console.warn('Could not prepare the alarm audio', err)
    }
  }

  const join = () => {
    const m = (monitor = new SignalMonitor(() => performance.now()))
    m.onChange(onSignal)
    const room = (link = joinHouse(code, 'viewer'))
    room.onPeer((peerId, role) => {
      if (stopped) return
      if (role === 'camera') m.cameraJoined(peerId)
      update()
    })
    room.onPeerGone((peerId) => {
      if (stopped) return
      streams.delete(peerId)
      m.peerLeft(peerId)
      update()
    })
    room.onStream((incoming, peerId) => {
      if (stopped) return
      streams.set(peerId, incoming)
      // If it isn't from the chosen camera, it isn't shown (render() only sets the chosen one's).
      m.streamArrived(peerId)
      update()
    })
    room.onBeat((beat, peerId) => {
      if (stopped) return
      m.beat(peerId, beat)
      if (peerId === m.cameraId) comforts.nightBeat(beat.night)
      update()
    })
    room.onError((err) => {
      if (stopped) return
      linkError.textContent = errorText(err)
      render()
    })
    timers.push(
      setInterval(() => {
        keepPlaying()
        update()
      }, TICK_MS),
      setInterval(() => void updateDiag(), DIAG_EVERY_MS),
    )
    render()
  }

  // Screen kept on while watching (the browser releases it in the background; it is requested on return).
  const keeper = new WakeKeeper({
    request: 'wakeLock' in navigator ? () => navigator.wakeLock.request('screen') : null,
    isVisible: () => document.visibilityState === 'visible',
  })
  void keeper.acquire()

  // Lock screen: title, and its play and pause buttons both bring the sound back (pausing the baby by
  // accident from there makes no sense).
  const session = 'mediaSession' in navigator ? navigator.mediaSession : null
  const resume = () => {
    if (!stopped && shown) playStream(shown)
  }
  if (session) {
    try {
      if (typeof MediaMetadata === 'function') session.metadata = new MediaMetadata({ title: T['title'] })
    } catch (err) {
      console.warn('Could not set the lock screen title', err)
    }
    for (const action of SESSION_ACTIONS) {
      try {
        session.setActionHandler(action, resume)
      } catch {
        // action not supported in this browser
      }
    }
  }

  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.visibilityState === 'visible') {
        if (shown) {
          blocked = false // so "Tap to view" doesn't show while the retry is being decided
          playStream(shown)
        }
        if (alarm?.sounding && ctx?.state !== 'running') ctx?.resume().catch(warn('Could not resume audio'))
      }
      void keeper.onVisibilityChange()
      update()
    },
    { signal: listeners.signal },
  )

  // The system may pause the audio (a call, Siri, another app using audio): then the baby can't be heard
  // and it can't say "Live". keepPlaying() retries every second; if the retry is rejected, "Tap to view"
  // shows; after AUDIO_LOST_MS without sound, red screen and alarm (liveStatus).
  // Our code never pauses: when the stream is removed or changed, `started` goes back to false.
  audio.addEventListener(
    'pause',
    () => {
      if (stopped || !shown) return
      setAudible(false)
      render()
    },
    { signal: listeners.signal },
  )
  audio.addEventListener(
    'playing',
    () => {
      if (stopped || !shown || audio.paused) return
      started = true
      setAudible(true)
      render()
    },
    { signal: listeners.signal },
  )

  // The card takes the aspect ratio of the incoming video (and changes it if it changes); before that, 3 / 4.
  const fitFeed = () => {
    if (video.videoWidth > 0 && video.videoHeight > 0) feed.style.setProperty('--ar', `${video.videoWidth} / ${video.videoHeight}`)
  }
  video.addEventListener('loadedmetadata', fitFeed, { signal: listeners.signal })
  video.addEventListener('resize', fitFeed, { signal: listeners.signal })

  expand.onclick = enterFull
  collapse.onclick = () => {
    exitFull()
    render()
    expand.focus({ preventScroll: true })
  }
  // In full screen, a tap with the controls hidden only shows them (it reaches nothing else); with them
  // visible, it restarts the countdown.
  feed.addEventListener(
    'click',
    (event) => {
      if (!fullView) return
      if (feed.classList.contains('controls-off')) {
        event.preventDefault()
        event.stopPropagation()
      }
      showControls()
    },
    { capture: true, signal: listeners.signal },
  )
  // If the browser's full screen is left some other way (Esc, a system gesture), the page's is left too.
  // And if the browser's arrives late, after the page's was already left, it is undone.
  document.addEventListener(
    'fullscreenchange',
    () => {
      if (!fullView && document.fullscreenElement === root) return void document.exitFullscreen().catch(() => {})
      if (!fullView || document.fullscreenElement) return
      exitFull()
      render()
    },
    { signal: listeners.signal },
  )
  // Once the screen's entrance is over, its animation is removed: on leaving full screen (which removes it
  // so the fixed card covers the screen) it isn't repeated.
  screen.addEventListener(
    'animationend',
    (event) => {
      if (event.target === screen) screen.classList.add('settled')
    },
    { signal: listeners.signal },
  )

  silence.onclick = () => {
    latch.silence()
    alarm?.stop()
    render()
  }

  tap.onclick = () => {
    tapBox.hidden = true
    tapNote.remove()
    tapHelp.hidden = false
    unlockAudio()
    if (keeper.supported && !keeper.held) void keeper.acquire()
    blocked = false // so the next render() doesn't show the button again while play() decides
    if (shown) return playStream(shown) // the video already arrived: retry play(), without rejoining the room
    if (link) return
    // Calling play() inside the tap unlocks this <audio>'s sound on iOS.
    audio.play().catch(() => {})
    join()
  }

  return () => {
    exitFull()
    stopped = true
    listeners.abort()
    timers.forEach(clearInterval)
    comforts.dispose()
    alarm?.stop()
    ctx?.close().catch(warn('Could not close the audio'))
    if (audioSession && audioSessionBefore !== null) {
      try {
        audioSession.type = audioSessionBefore
      } catch (err) {
        console.warn('Could not restore the audio session', err)
      }
    }
    link?.leave().catch(warn('Could not leave the room'))
    void keeper.release()
    if (session) {
      for (const action of SESSION_ACTIONS) {
        try {
          session.setActionHandler(action, null)
        } catch {
          // action not supported in this browser
        }
      }
      session.metadata = null
    }
    video.srcObject = null
    audio.srcObject = null
    root.classList.remove('no-signal')
    root.replaceChildren()
  }
}
