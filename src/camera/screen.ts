import { shareUrl } from '../house'
import { joinHouse, type Link } from '../link'
import { h, screenHeading, setText, type CameraDeps } from '../screen'
import { T, errorText, fill } from '../texts'
import { captureErrorDetail, captureErrorMessage, startCapture, videoConstraints, type Facing } from './capture'
import { describeCapture, restartReason, type RestartReason } from './capturediag'
import { describeControls, frameRateReached, nightConstraints, nightDisplay } from './night'
import { CaptureWatchdog, STALL_MS, tracksAlive } from './watchdog'
import { icon, type IconName } from '../ui/icons'
import { createQrSheet } from '../ui/qrsheet'
import { WakeKeeper } from '../wakelock'

export const BEAT_INTERVAL_MS = 2000
export const DIM_AFTER_MS = 10000
const TICK_MS = 1000
const DIM_MOVE_MS = 60_000
// The QR closes by itself: while open, the screen doesn't dim and could stay on all night.
export const QR_CLOSE_MS = 60_000
// If sending the video to a viewer fails, it is tried again (once) after this time.
export const SEND_RETRY_MS = 3000

const stopTracks = (s: MediaStream) => s.getTracks().forEach((t) => t.stop())
const warn = (what: string) => (err: unknown) => console.warn(what, err)
const errorName = (err: unknown): string =>
  typeof err === 'object' && err !== null && typeof (err as { name?: unknown }).name === 'string'
    ? (err as { name: string }).name
    : String(err)

// Tray action: icon and short label on screen; the accessible name is the full one.
const action = (glyph: IconName, short: string, name: string) => {
  const button = h('button', { type: 'button', className: 'act' }, icon(glyph), h('span', { textContent: short }))
  button.setAttribute('aria-label', name)
  return button
}

// The camera screen (what gets painted; the decisions are made by the capture, the watchdog and night mode):
// - the preview card (`.feed`), with the video's aspect ratio; on top, back, the "Streaming"/"Stopped"
//   pill and the viewers pill;
// - notices in cards below the preview, and the tray (flip, night, add; the night mode line, the dimming
//   hint and "Technical details");
// - the black dimming layer and the QR sheet go next to the `.screen`, not inside it (its entrance uses
//   `transform`, which would make the screen the containing block of the fixed layers).
export function mountCamera(root: HTMLElement, { code, go, firstRun }: CameraDeps): () => void {
  const back = h('button', { type: 'button', className: 'round' }, icon('back'))
  back.setAttribute('aria-label', T['back'])
  back.onclick = () => go('setup')
  // "Starting the camera…" until the first attempt resolves; then "Streaming" or "Stopped".
  const recDot = h('span', { className: 'dot dot-muted' })
  const recText = h('span', { textContent: T['camera starting'] })
  const status = h('p', { className: 'pill status pill-muted' }, recDot, recText)
  status.setAttribute('role', 'status')
  const viewersText = h('span', {})
  const viewersPill = h('p', { className: 'pill viewers', hidden: true }, icon('eye'), viewersText)
  // Why it isn't streaming, and "Try again". The alert is the text alone: the button isn't read out with it.
  const captureText = h('p', {})
  captureText.setAttribute('role', 'alert')
  const retry = h('button', { type: 'button', className: 'btn notice-action', textContent: T['try again'] })
  const captureNotice = h('div', { className: 'notice notice-error', hidden: true }, h('div', { className: 'notice-body' }, captureText, retry))
  const duplicate = h('p', { className: 'notice notice-warn', textContent: T['camera duplicate'], hidden: true })
  duplicate.setAttribute('role', 'status')
  const linkError = h('p', { className: 'notice notice-error', hidden: true })
  linkError.setAttribute('role', 'alert')
  const wakeWarning = h('p', { className: 'notice notice-warn', textContent: T['no wake lock'], hidden: true })
  wakeWarning.setAttribute('role', 'status')
  const preview = h('video', { defaultMuted: true, muted: true, playsInline: true, autoplay: true })
  const feed = h('div', { className: 'feed' }, preview, h('div', { className: 'feed-top' }, back, status, viewersPill))
  const flip = action('flip', T['action flip'], T['switch camera button'])
  const share = action('qr', T['action add'], T['qr button'])
  // Night mode from here too: until there is a capture there is no track to ask.
  const nightButton = action('moon', T['action night'], T['night button'])
  nightButton.disabled = true
  const nightLabel = h('p', { className: 'night-label' })
  const nightWarn = h('p', { className: 'tray-warn', textContent: T['night unsupported camera'], hidden: true })
  const controls = h('p', { className: 'diag' }) // which controls this camera offers (night mode)
  const captureLine = h('p', { className: 'diag' }) // what the capture watchdog sees (diagnostics)
  const errorLine = h('p', { className: 'diag', hidden: true }) // the last getUserMedia error, by its name
  const tech = h(
    'details',
    { className: 'tech' },
    h('summary', {}, icon('chevron'), T['technical details']),
    controls,
    captureLine,
    errorLine,
  )
  const screen = h(
    'main',
    { className: 'screen camera' },
    screenHeading(T['camera button']),
    h('div', { className: 'camera-stage' }, feed, captureNotice, duplicate, linkError, wakeWarning),
    h(
      'div',
      { className: 'tray camera-tray' },
      h('div', { className: 'acts' }, flip, nightButton, share),
      h('div', { className: 'night-state' }, nightLabel, nightWarn),
      h('p', { className: 'camera-hint', textContent: T['camera dimmed'] }),
      tech,
    ),
  )
  const dimText = h('p', { className: 'dim-text' })
  const dim = h('div', { className: 'dim', hidden: true }, dimText)
  const qrSheet = createQrSheet({ url: () => shareUrl(location.href, code), onClose: () => qrClosed() })
  root.append(screen, dim, qrSheet.el)

  // The card takes the aspect ratio of the camera's video (and follows it if it changes); before that, 3 / 4.
  const fitFeed = () => {
    if (preview.videoWidth > 0 && preview.videoHeight > 0) feed.style.setProperty('--ar', `${preview.videoWidth} / ${preview.videoHeight}`)
  }

  // The first pill and its notice: `null` while the camera opens; then streaming or not, with the reason.
  const showRecording = (state: null | { ok: true } | { ok: false; reason: string }) => {
    const tone = !state ? 'muted' : state.ok ? 'rec' : 'alert'
    status.className = `pill status pill-${tone}`
    recDot.className = `dot ${tone === 'muted' ? 'dot-muted' : 'dot-alert'}`
    recDot.hidden = tone === 'alert'
    setText(recText, !state ? T['camera starting'] : state.ok ? T['camera streaming'] : T['camera stopped'])
    setText(captureText, state && !state.ok ? state.reason : '')
    captureNotice.hidden = !state || state.ok
    // Stopped without ever having had a picture: the empty card stays short, so the notice and the tray
    // are visible without scrolling. While opening, 3 / 4; with a picture, the video's aspect ratio.
    feed.classList.toggle('feed-short', !!state && !state.ok && !stream)
  }

  // Dimming: the black layer is the state (`dim.hidden`); while it is up, the screen underneath carries
  // `dimmed`, which stops all its animations (nothing moves all night).
  const setDimmed = (on: boolean) => {
    dim.hidden = !on
    screen.classList.toggle('dimmed', on)
  }

  let stopped = false
  const listeners = new AbortController() // the screen's, until unmount()
  preview.addEventListener('loadedmetadata', fitFeed, { signal: listeners.signal })
  preview.addEventListener('resize', fitFeed, { signal: listeners.signal })
  let trackListeners = new AbortController() // those on the current stream's tracks
  const timers: ReturnType<typeof setInterval>[] = []
  let dimTimer: ReturnType<typeof setTimeout> | undefined
  let qrTimer: ReturnType<typeof setTimeout> | undefined
  const retryTimers = new Set<ReturnType<typeof setTimeout>>() // sendStream retries

  let link: Link | null = null
  let watchdog: CaptureWatchdog | null = null // exists once there is a capture
  let stream: MediaStream | null = null
  let facing: Facing = 'environment'
  let busy = true // a getUserMedia is in progress
  let lastAttemptAt = performance.now()
  let captureError: string | null = null
  // The technical side of the last getUserMedia error (its name), for "Technical details".
  const showErrorDetail = (err: unknown) => {
    errorLine.textContent = fill(T['diag capture error'], { name: captureErrorDetail(err) })
    errorLine.hidden = false
  }
  // Tracks that may be on the connections' senders; replaceTrack starts from them.
  let sending = new Set<MediaStreamTrack>()
  const present = new Map<string, object>() // viewers that said hello and haven't left
  const viewers = new Set<string>() // those that also already receive the video
  const cameras = new Set<string>() // other cameras in the same house
  const viewerPeers = new Set<string>() // peers that said hello as a viewer: the only ones who ask for night mode
  let nightWanted = false // the last thing asked for (by a viewer or by this screen's button)
  let nightOn = false // what the beats say: true only if the last attempt to turn it on worked
  let nightTry = 0 // to discard results from attempts already superseded
  let nightDone = 0 // the newest attempt that has finished: if it is nightTry, none is pending
  // Diagnostics (only observed, decides nothing): automatic capture restarts and their reason.
  let restarts = 0
  let lastReason: RestartReason | null = null
  let lastRestartError: string | null = null

  const captureDiagLine = () =>
    describeCapture({
      time: preview.currentTime,
      paused: preview.paused,
      videoReady: preview.readyState,
      tracks: stream?.getTracks() ?? [],
      watchdogOk: !!watchdog && watchdog.ok,
      restarts,
      lastReason,
      lastError: lastRestartError,
      visible: document.visibilityState === 'visible',
    })

  // Good capture: the preview's time moves forward and the tracks are live and unmuted.
  // A muted track (iOS: a call, Siri, the Camera app) makes it bad at once, and it becomes good
  // again by itself when it is unmuted.
  const captureOk = () => !!watchdog && watchdog.ok && !!stream && tracksAlive(stream.getTracks())

  // Night mode button and line: what is actually applied, the same as the beats carry.
  const showNight = () => {
    const shown = nightDisplay({ wanted: nightWanted, on: nightOn, settled: nightDone === nightTry })
    nightButton.disabled = !stream
    nightButton.setAttribute('aria-pressed', String(shown.pressed))
    nightLabel.textContent = T[shown.label]
    nightWarn.hidden = !shown.warn
  }
  showNight() // before the capture: off, and the button can't be pressed

  const render = () => {
    const ok = captureOk()
    showNight()
    showWakeWarning()
    const reason = captureError ?? T['reason camera-stopped']
    showRecording(ok ? { ok: true } : { ok: false, reason })
    viewersText.textContent = fill(T['camera viewers'], { n: viewers.size })
    viewersPill.hidden = false
    // The faint text on the dimmed screen says it in one line, as before.
    const line = ok ? fill(T['camera status'], { n: viewers.size }) : reason
    duplicate.hidden = cameras.size === 0
    dimText.textContent = duplicate.hidden ? line : `${line} · ${duplicate.textContent}`
    captureLine.textContent = captureDiagLine()
    dimText.textContent += `\n${captureLine.textContent}`
  }

  // Screen kept on.
  const keeper = new WakeKeeper({
    request: 'wakeLock' in navigator ? () => navigator.wakeLock.request('screen') : null,
    isVisible: () => document.visibilityState === 'visible',
  })
  // Warn if there is no support, or if we don't hold the lock with the page visible
  // (the browser releases it in the background and may refuse it on return).
  const showWakeWarning = () => {
    const visible = document.visibilityState === 'visible'
    wakeWarning.hidden = keeper.supported && (keeper.held || !visible)
  }
  let wakePending = false
  const acquireWake = () => {
    if (wakePending) return
    wakePending = true
    void keeper.acquire().then(() => {
      wakePending = false
      if (!stopped) showWakeWarning()
    })
  }
  acquireWake()
  document.addEventListener(
    'visibilitychange',
    () =>
      void keeper.onVisibilityChange().then(() => {
        if (!stopped) showWakeWarning()
      }),
    { signal: listeners.signal },
  )
  // A tap is also a chance to ask for the wake lock again if we don't have it.
  const retryWake = () => {
    if (keeper.supported && !keeper.held) acquireWake()
  }

  // Dimming: after DIM_AFTER_MS without a touch, a black layer with the status very faint.
  const moveDimText = () => {
    dimText.style.top = `${10 + Math.random() * 70}%`
    dimText.style.left = `${5 + Math.random() * 45}%`
  }
  const wake = () => {
    setDimmed(false)
    clearTimeout(dimTimer)
    if (watchdog && !qrSheet.isOpen)
      dimTimer = setTimeout(() => {
        moveDimText()
        setDimmed(true)
      }, DIM_AFTER_MS)
  }
  root.addEventListener(
    'pointerdown',
    () => {
      // With the screen dimmed, the layer handles the tap in its `click`.
      if (!dim.hidden) return
      retryWake()
      wake()
    },
    { capture: true, signal: listeners.signal },
  )
  // The layer isn't removed on pointerdown: iOS fires the click where the touch ends, and if the layer
  // were already gone, it would press the button underneath (e.g. "Back", which stops the stream).
  dim.addEventListener(
    'click',
    (e) => {
      e.preventDefault()
      e.stopPropagation()
      retryWake()
      wake()
    },
    { signal: listeners.signal },
  )

  // QR to add devices without stopping the stream, in a sheet. "Close" or a tap outside closes it,
  // and otherwise it closes by itself after QR_CLOSE_MS (then it dims as usual). The first time (freshly
  // created code) it opens by itself as soon as there is a capture. Every way of closing it goes through qrClosed().
  const closeQr = () => qrSheet.close()
  const qrClosed = () => {
    clearTimeout(qrTimer)
    if (!stopped) wake()
  }
  const openQr = () => {
    qrSheet.open()
    setDimmed(false)
    clearTimeout(dimTimer)
    clearTimeout(qrTimer)
    qrTimer = setTimeout(closeQr, QR_CLOSE_MS)
  }
  share.onclick = openQr

  // Night mode (experimental) on the current video track. If the browser can't do it, it stays off
  // and the capture carries on as it was. The beats say `night` only if the track really runs at the
  // requested fps.
  const tryNight = async (attempt: number) => {
    // There is already a newer attempt (another request or a new track): this one does nothing.
    if (stopped || attempt !== nightTry) return
    const track = stream?.getVideoTracks()[0]
    if (!track || typeof track.applyConstraints !== 'function') {
      nightOn = false // this track can't: the beats must not say yes
      return
    }
    const on = nightWanted
    try {
      const caps = typeof track.getCapabilities === 'function' ? track.getCapabilities() : undefined
      const wanted = nightConstraints(caps, on)
      // applyConstraints replaces all constraints: the capture's are repeated.
      const base: MediaTrackConstraints = { ...videoConstraints(facing), frameRate: wanted.frameRate }
      // The fps on their own first: Chrome ignores frameRate if it goes in the same call as exposure.
      await track.applyConstraints(base)
      // Exposure is an extra: if it fails, it is logged to the console and the fps already set stay.
      if (wanted.advanced)
        await track.applyConstraints({ ...base, advanced: wanted.advanced }).catch(warn('Could not adjust the exposure'))
      if (stopped || attempt !== nightTry) return
      const settings = typeof track.getSettings === 'function' ? track.getSettings() : {}
      if (frameRateReached(settings, wanted)) nightOn = on
      else {
        nightOn = false
        console.warn('The camera did not apply the night mode fps', settings.frameRate, wanted.frameRate)
      }
    } catch (err) {
      if (!stopped && attempt === nightTry) nightOn = false
      console.warn('Could not apply night mode', err)
    }
  }
  // Attempts go one at a time: two applyConstraints at once could finish in a different order.
  // `nightOn` doesn't change while applying: the result (tryNight) changes it. That way, applying the same
  // thing again (capture restart, camera switch, a repeated request) doesn't make the beats flicker.
  let nightChain = Promise.resolve()
  const applyNight = () => {
    const attempt = ++nightTry
    nightChain = nightChain
      .then(() => tryNight(attempt))
      .finally(() => {
        nightDone = Math.max(nightDone, attempt)
        if (!stopped) showNight()
      })
    showNight()
  }
  // Asks for the opposite of what is applied now, like the viewer's button: the last press wins.
  nightButton.onclick = () => {
    if (!stream) return
    nightWanted = !nightOn
    applyNight()
  }

  const useStream = (s: MediaStream) => {
    stream = s
    preview.srcObject = s
    preview.play().catch(() => {}) // autoplay already tries; this covers the srcObject change
    trackListeners.abort()
    trackListeners = new AbortController()
    for (const track of s.getTracks()) {
      const signal = trackListeners.signal
      track.addEventListener('ended', () => watchdog?.trackEnded(), { signal })
      track.addEventListener('mute', render, { signal })
      track.addEventListener('unmute', render, { signal })
    }
    const video = s.getVideoTracks()[0]
    controls.textContent = describeControls(video && typeof video.getCapabilities === 'function' ? video.getCapabilities() : undefined)
    // A new track (restart or "Switch camera") starts without night mode: it is applied again if
    // wanted, and meanwhile the beats keep saying what is wanted (no flicker); if not wanted, it is
    // already off.
    nightTry++
    if (nightWanted) applyNight()
    else {
      nightOn = false
      nightDone = nightTry // nothing left to try
      showNight()
    }
  }

  // Moves every track being sent over to `fresh`. true if all of them were replaced.
  const replaceAll = async (room: Link, fresh: MediaStream): Promise<boolean> => {
    const old = [...sending]
    const done = await Promise.all(
      old.map((track) => {
        const next = fresh.getTracks().find((t) => t.kind === track.kind)
        if (!next) return false
        return room.replaceTrack(track, next).then(
          () => true,
          (err: unknown) => {
            console.warn('Could not replace the sent track', err)
            return false
          },
        )
      }),
    )
    sending = new Set([...fresh.getTracks(), ...old.filter((_, i) => !done[i])])
    return done.every(Boolean)
  }

  // New getUserMedia (camera stopped or camera switch).
  // `auto`: a watchdog restart (not "Switch camera"); only used for diagnostics.
  const recapture = (next: Facing, auto = false) => {
    const room = link
    const dog = watchdog
    if (!room || !dog) return
    busy = true
    lastAttemptAt = performance.now()
    // iOS only allows one capture at a time: release the previous one before asking for another.
    if (stream) stopTracks(stream)
    startCapture(next)
      .then(
        async (fresh) => {
          if (stopped) return stopTracks(fresh)
          if (auto) lastRestartError = null
          facing = next
          captureError = null
          errorLine.hidden = true
          useStream(fresh)
          const replaced = await replaceAll(room, fresh)
          if (stopped) return
          // If any viewer is still on the old track, the capture doesn't count as good.
          if (replaced) dog.restarted()
          else dog.trackEnded()
        },
        (err: unknown) => {
          if (stopped) return
          if (auto) lastRestartError = errorName(err)
          captureError = captureErrorMessage(err)
          showErrorDetail(err)
          dog.trackEnded()
        },
      )
      .finally(() => {
        busy = false
        if (!stopped) render()
      })
  }
  flip.onclick = () => {
    if (!busy) recapture(facing === 'environment' ? 'user' : 'environment')
  }

  const tick = () => {
    if (!watchdog) return
    const tracks = stream?.getTracks() ?? []
    // A track that ended without an event also means stopped. While restarting, the old ones
    // are stopped on purpose: recapture() decides the outcome.
    if (!busy && tracks.some((t) => t.readyState === 'ended')) watchdog.trackEnded()
    // With a muted track progress isn't counted: if it lasts, the restart comes after STALL_MS.
    else if (tracksAlive(tracks)) watchdog.frame(preview.currentTime)
    // In the background Safari doesn't allow capturing: it is retried on returning to the foreground.
    const visible = document.visibilityState === 'visible'
    if (!watchdog.ok && !busy && visible && performance.now() - lastAttemptAt >= STALL_MS) {
      // Diagnostics: the reason, with the tracks as they are before recapture() stops them.
      restarts++
      lastReason = restartReason(tracks)
      console.info(captureDiagLine())
      recapture(facing, true)
    }
    render()
  }

  const start = (captured: MediaStream) => {
    busy = false
    errorLine.hidden = true
    watchdog = new CaptureWatchdog(() => performance.now())
    useStream(captured)
    sending = new Set(captured.getTracks())
    render()
    wake()
    if (firstRun) openQr()
    const room = (link = joinHouse(code, 'camera'))
    // Sends the video to a viewer. If it fails, it is retried once after SEND_RETRY_MS if the viewer
    // and the screen are still there (and a later hello can always try again).
    const sendTo = (peerId: string, retry: boolean) => {
      // A repeated hello from someone who already receives (or is receiving) the video doesn't resend it.
      if (stopped || present.has(peerId) || !stream) return
      const visit = {}
      present.set(peerId, visit)
      // Always the current stream: after a capture restart, a newcomer gets the new one.
      room.sendStream(stream, peerId).then(
        () => {
          // If it left in the meantime, or the screen is gone, it doesn't count.
          if (stopped || present.get(peerId) !== visit) return
          viewers.add(peerId)
          // A viewer is receiving the video: an earlier link error no longer applies.
          linkError.textContent = ''
          linkError.hidden = true
          render()
        },
        (err: unknown) => {
          // So that a later hello can try again.
          if (present.get(peerId) === visit) present.delete(peerId)
          console.warn('Could not send the video to the viewer', peerId, err)
          if (!retry || stopped) return
          const timer = setTimeout(() => {
            retryTimers.delete(timer)
            if (viewerPeers.has(peerId)) sendTo(peerId, false)
          }, SEND_RETRY_MS)
          retryTimers.add(timer)
        },
      )
    }
    room.onPeer((peerId, role) => {
      if (role === 'camera') {
        cameras.add(peerId)
        render()
        return
      }
      viewerPeers.add(peerId)
      sendTo(peerId, true)
    })
    room.onPeerGone((peerId) => {
      present.delete(peerId)
      viewers.delete(peerId)
      cameras.delete(peerId)
      viewerPeers.delete(peerId)
      render()
    })
    room.onNight((on, peerId) => {
      if (stopped || !viewerPeers.has(peerId)) return
      nightWanted = on
      applyNight()
    })
    room.onError((err) => {
      linkError.textContent = errorText(err)
      linkError.hidden = false
    })
    timers.push(
      setInterval(tick, TICK_MS),
      setInterval(() => room.sendBeat({ captureOk: captureOk(), viewers: viewers.size, night: nightOn }), BEAT_INTERVAL_MS),
      setInterval(moveDimText, DIM_MOVE_MS),
    )
  }

  // The first capture. If it fails there is no watchdog yet to try again: "Try again" calls it again.
  const firstCapture = () => {
    busy = true
    lastAttemptAt = performance.now()
    showRecording(null)
    startCapture(facing).then(
      (captured) => {
        if (stopped) stopTracks(captured)
        else start(captured)
      },
      (err: unknown) => {
        busy = false
        if (stopped) return
        showErrorDetail(err)
        showRecording({ ok: false, reason: captureErrorMessage(err) })
      },
    )
  }
  // "Try again": the first capture again, or a new capture like the watchdog's (it doesn't wait for STALL_MS).
  retry.onclick = () => {
    if (busy) return
    if (watchdog) recapture(facing)
    else firstCapture()
  }
  firstCapture()

  return () => {
    stopped = true
    // Before removing it: once closed, it leaves nothing inert and no Escape listener.
    qrSheet.close()
    listeners.abort()
    trackListeners.abort()
    timers.forEach(clearInterval)
    clearTimeout(dimTimer)
    clearTimeout(qrTimer)
    retryTimers.forEach(clearTimeout)
    if (stream) stopTracks(stream)
    link?.leave().catch((err: unknown) => console.warn('Could not leave the room', err))

    void keeper.release()
    preview.srcObject = null
    root.replaceChildren()
  }
}
