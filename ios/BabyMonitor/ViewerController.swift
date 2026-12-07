import AVFoundation
import BabyMonitorKit
import Foundation
import Network
import os
import WebRTC

/// Viewer mode: finds the camera over Bonjour, connects, receives video and sound, and watches the
/// heartbeats. If anything cuts out, it searches again on its own without anyone touching anything.
@Observable @MainActor
final class ViewerController {
    private(set) var status: SignalWatch.Status = .searching
    private(set) var videoTrack: RTCVideoTrack? {
        didSet {
            media.attach(videoTrack)
            pip.attach(videoTrack)
        }
    }
    /// The camera accepts voice: you can talk to it.
    private(set) var canTalk = false
    private(set) var talking = false
    let toast = Toast()
    /// The floating window with the picture, when leaving the app.
    let pip = ViewerPiP()
    /// The Live Activity (Lock Screen and Dynamic Island).
    private let activity = ViewerActivity()
    /// The last lullaby requested, for the Live Activity button.
    private var lastLullaby: Lullaby = .brahms
    private var lastSnapshotRequest: Date?
    /// How often a small snapshot is requested from the camera for the Live Activity.
    static let snapshotEvery: TimeInterval = 10
    let media: ViewerMedia
    /// Why the camera can't be found, if it's taking a while.
    private(set) var searchProblem: Problem?
    /// The other side has a different protocol version.
    private(set) var versionMismatch = false
    /// Night mode was requested and after 6 s the camera hasn't applied it.
    private(set) var nightUnsupported = false
    private var nightRequest: (on: Bool, at: Date)?
    /// The alarm is sounding (the signal is lost and this reason hasn't been silenced).
    private(set) var alarmSounding = false
    private var latch = AlarmLatch()
    private var currentLoss: SignalWatch.Loss?
    /// Camera warnings going on (low battery, too hot), and whether each has been notified yet: each
    /// episode is told once, until a heartbeat shows it's over.
    private var warnings: [SignalNotifier.CameraWarning: Bool] = [:]
    let audio = ViewerAudio()
    private let notifier = SignalNotifier()
    /// Notifications are denied or provisional: a "No signal" in the background would go unnoticed.
    var notificationsDenied: Bool { notifier.notificationsDenied }
    /// The phone's volume is low: the alarm may not be heard.
    var volumeLow: Bool { audio.volumeLow }
    /// Your voice to the camera: muted until "Talk" is held down.
    private let voice: RTCAudioTrack
    static let nightAnswerTimeout: TimeInterval = 6

    /// After this long searching, the hint about camera mode and the same Wi-Fi shows up.
    static let searchHint: TimeInterval = 10

    private let house: HouseKey
    private let deviceID: String
    private let finder: CameraFinder
    private var watch = SignalWatch()
    private var channel: ControlChannel?
    private var link: PeerLink?
    private var ticker: Timer?
    private var searchingSince: Date?
    /// When the current channel opened: if no heartbeat arrives within 10 s, it's closed and the search starts again.
    private var connectedAt: Date?
    /// Candidates that arrive before the offer.
    private var earlyCandidates: [Candidate] = []
    private var running = false

    private static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "viewer")
    static let firstBeatTimeout: TimeInterval = 10
    /// With a different app version on the camera there's no point retrying every second.
    static let mismatchRetry: TimeInterval = 15

    init(house: HouseKey, deviceID: String) {
        self.house = house
        self.deviceID = deviceID
        finder = CameraFinder(house: house)
        media = ViewerMedia(toast: toast)
        let factory = RTC.viewerFactory
        voice = factory.audioTrack(with: factory.audioSource(with: RTC.constraints), trackId: "voice0")
        voice.isEnabled = false
    }

    /// The camera's last heartbeat while there's a signal (its battery, its heat…); nil without one,
    /// since the values would be stale.
    var camera: Beat? {
        guard case let .live(beat) = status else { return nil }
        return beat
    }

    /// A percentage in this device's language ("45%", "45 %").
    static func percent(_ level: Int) -> String {
        (Double(level) / 100).formatted(.percent)
    }

    /// The banner (and notification) when the camera's battery is low and it isn't plugged in.
    static func batteryWarning(_ level: Int) -> String {
        String(localized: "The camera’s battery is at \(percent(level)). Plug it in.", comment: "The camera's battery is low and it isn't charging")
    }

    /// The banner (and notification) when the camera phone is too hot.
    static var heatWarning: String {
        String(localized: "The camera is overheating and may stop. Move it out of the sun and away from heat, and take it out of its case.")
    }

    /// What's playing on the camera, according to the last heartbeat.
    var lullaby: Lullaby? {
        guard case let .live(beat) = status else { return nil }
        return beat.lullaby.flatMap(Lullaby.init)
    }

    /// Asks the camera for a lullaby, or to stop (`nil`). What's playing arrives in the heartbeat.
    func playLullaby(_ lullaby: Lullaby?) {
        channel?.send(.lullaby(lullaby?.rawValue))
    }

    /// Press and hold: opens the microphone to the camera and mutes the baby on this phone.
    func talk(_ on: Bool) {
        guard on else { return stopTalking() }
        guard canTalk, !talking else { return }
        switch AVAudioApplication.shared.recordPermission {
        case .granted:
            guard ViewerAudioDevice.shared.startTalking() else { return toast.show(String(localized: "Can’t open the microphone")) }
            voice.isEnabled = true
            talking = true
        case .undetermined:
            AVAudioApplication.requestRecordPermission { granted in
                Task { @MainActor in
                    if granted {
                        self.toast.show(String(localized: "All set: press and hold to talk"))
                    } else {
                        self.toast.show(Self.micDenied, opensSettings: true)
                    }
                }
            }
        default:
            toast.show(Self.micDenied, opensSettings: true)
        }
    }

    private static var micDenied: String { String(localized: "Microphone access is off. Turn it on in Settings to talk.") }

    private func stopTalking() {
        guard talking else { return }
        ViewerAudioDevice.shared.stopTalking()
        voice.isEnabled = false
        talking = false
    }

    func start() {
        guard !running else { return }
        running = true
        audio.start()
        notifier.requestPermission()
        activity.start()
        MonitorActions.toggleNight = { [weak self] in
            guard let self, case let .live(beat) = status else { return }
            requestNight(!beat.night)
        }
        MonitorActions.toggleLullaby = { [weak self] in
            guard let self else { return }
            playLullaby(lullaby == nil ? lastLullaby : nil)
        }
        MonitorActions.nextLullaby = { [weak self] in
            guard let self, let current = lullaby,
                  let index = Lullaby.allCases.firstIndex(of: current) else { return }
            playLullaby(Lullaby.allCases[(index + 1) % Lullaby.allCases.count])
        }
        finder.onFound = { [weak self] endpoint in self?.connect(to: endpoint) }
        finder.onProblem = { [weak self] problem in
            switch problem {
            case .localNetworkDenied:
                self?.searchProblem = Problem(
                    text: String(localized: "Local network access is off, so the camera can’t be found. Turn it on in Settings › Privacy & Security › Local Network."),
                    opensSettings: true)
            case let .failed(error):
                Self.log.error("Search failed: \(error, privacy: .public)")
                self?.searchProblem = Problem(text: String(localized: "Can’t search the Wi-Fi network right now. Check that Wi-Fi is on. The app keeps trying on its own."))
            }
        }
        search()
        ticker = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
    }

    /// Asks the camera to turn night mode on or off; what was applied arrives in the heartbeat.
    func requestNight(_ on: Bool) {
        nightRequest = (on, Date())
        nightUnsupported = false
        channel?.send(.night(on: on))
    }

    func stop() {
        guard running else { return }
        running = false
        ticker?.invalidate()
        ticker = nil
        finder.stop()
        teardown(sayingBye: true)
        audio.stop()
        notifier.stop()
        pip.stop()
        activity.stop()
        MonitorActions.toggleNight = nil
        MonitorActions.toggleLullaby = nil
        MonitorActions.nextLullaby = nil
        alarmSounding = false
        latch = AlarmLatch()
        currentLoss = nil
        warnings = [:]
    }

    /// Silences the alarm for the current reason; a different reason sets it off again.
    func silenceAlarm() {
        latch.silence()
        refresh()
    }

    private func search() {
        guard running, channel == nil else { return }
        searchingSince = searchingSince ?? Date()
        finder.start()
    }

    private func connect(to endpoint: NWEndpoint) {
        guard running, channel == nil else { return }
        finder.stop()
        let channel = ControlChannel(to: endpoint, house: house, role: .viewer)
        self.channel = channel
        connectedAt = Date()
        channel.onMessage = { [weak self, weak channel] message in
            guard let self, let channel, channel === self.channel else { return }
            handle(message)
        }
        channel.onClose = { [weak self, weak channel] _ in
            guard let self, let channel, channel === self.channel else { return }
            teardown(sayingBye: false)
            // Wait a moment before searching again, so as not to spin if the camera is still going away.
            let delay = versionMismatch ? Self.mismatchRetry : 1
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in self?.search() }
        }
        channel.start()
        channel.send(.hello(Hello(role: .viewer, id: deviceID)))
    }

    private func handle(_ message: Message) {
        switch message {
        case let .hello(hello):
            guard hello.role == .camera else {
                channel?.close()
                return
            }
            versionMismatch = hello.version != protocolVersion
            if versionMismatch { channel?.close() }
        case let .offer(sdp):
            link?.close()
            guard let channel, let link = PeerLink(channel: channel, factory: RTC.viewerFactory) else {
                channel?.close()
                return
            }
            link.onRemoteVideo = { [weak self] track in self?.videoTrack = track }
            link.onVoiceReady = { [weak self] ready in self?.canTalk = ready }
            link.onIceState = { [weak self] state in
                if state == .failed { self?.channel?.close() }
            }
            link.onFailure = { [weak self] in self?.channel?.close() }
            self.link = link
            link.acceptOffer(sdp, voice: voice)
            earlyCandidates.forEach(link.addRemoteCandidate)
            earlyCandidates = []
        case let .candidate(candidate):
            if let link { link.addRemoteCandidate(candidate) } else { earlyCandidates.append(candidate) }
        case let .beat(beat):
            watch.beat(beat, at: Date())
            if let request = nightRequest, beat.night == request.on {
                nightRequest = nil
                nightUnsupported = false
            }
            searchingSince = nil
            searchProblem = nil
            refresh()
        case .bye:
            channel?.close()
        case let .snapshot(jpeg):
            if let jpeg { activity.saveSnapshot(jpeg) }
        case .answer, .night, .lullaby, .unknown:
            break
        }
    }

    private func tick() {
        refresh()
        if let request = nightRequest, Date().timeIntervalSince(request.at) > Self.nightAnswerTimeout {
            nightRequest = nil
            nightUnsupported = request.on
        }
        // No heartbeats: the connection is dead even if TCP doesn't know yet. Close it and search again.
        if case .lost(.noBeat) = status, channel != nil { channel?.close() }
        if case let .live(beat) = status, beat.video,
           Date().timeIntervalSince(lastSnapshotRequest ?? .distantPast) >= Self.snapshotEvery {
            lastSnapshotRequest = Date()
            channel?.send(.snapshot(nil))
        }
        if watch.lastBeat == nil, let since = connectedAt, Date().timeIntervalSince(since) > Self.firstBeatTimeout {
            channel?.close()
        }
        if let since = searchingSince, Date().timeIntervalSince(since) > Self.searchHint, searchProblem == nil {
            searchProblem = Problem(text: String(localized: "Can’t find the camera. Check that it’s in camera mode and that both devices are on the same Wi-Fi (not the guest network)."))
        }
    }

    private func refresh() {
        status = watch.status(at: Date(), audioStoppedSince: audio.stoppedSince)
        guard running else { return }
        let loss: SignalWatch.Loss? = if case let .lost(loss) = status { loss } else { nil }
        alarmSounding = latch.update(loss)
        if let loss, loss != currentLoss, alarmSounding { notifier.lost(Self.text(for: loss)) }
        currentLoss = loss
        pip.setNotice(loss.map { _ in String(localized: "No signal") })
        if let lullaby { lastLullaby = lullaby }
        let signal: ViewerActivity.State.Signal = switch status {
        case .searching: .searching
        case let .live(beat): beat.video ? .live : .soundOnly
        case .lost: .lost
        }
        let night = if case let .live(beat) = status { beat.night } else { false }
        let lowBattery = camera.flatMap { $0.batteryLow ? $0.battery : nil }
        activity.update(signal: signal, night: night, lullaby: lullaby?.localizedTitle, cameraBattery: lowBattery,
                        reason: loss.map(Self.text(for:)))
        audio.alarm(alarmSounding)
        if case .live = status { notifier.update(live: true) } else { notifier.update(live: false) }
        checkCamera()
    }

    /// Low battery and heat on the camera phone: they don't sound the alarm (the monitoring works),
    /// but they need the parent before it stops. Each episode vibrates once when it begins (the banner
    /// says it on screen) and, with the app in the background, notifies once: the battery only when
    /// about to run out (≤ 10 %), the heat straight away. Without a signal nothing is known, so an
    /// episode carries on until a heartbeat shows it's over.
    private func checkCamera() {
        guard let camera else { return }
        follow(.battery, on: camera.batteryLow, over: camera.battery != nil && !camera.batteryLow,
               notifyNow: camera.batteryCritical, title: String(localized: "Camera battery low")) {
            Self.batteryWarning(camera.battery ?? 0)
        }
        follow(.heat, on: camera.overheating, over: camera.thermalState != nil && !camera.overheating,
               notifyNow: camera.overheating, title: String(localized: "Camera too hot")) {
            Self.heatWarning
        }
    }

    private func follow(_ warning: SignalNotifier.CameraWarning, on: Bool, over: Bool, notifyNow: Bool,
                        title: @autoclosure () -> String, body: () -> String) {
        if on, warnings[warning] == nil {
            Self.log.info("Camera warning: \(warning.rawValue, privacy: .public)")
            warnings[warning] = false
            notifier.began(warning)
            Announcer.say(body())
        } else if over, warnings[warning] != nil {
            warnings[warning] = nil
            notifier.clear(warning)
        }
        if notifyNow, warnings[warning] == false, notifier.notify(warning, title: title(), body: body()) {
            warnings[warning] = true
        }
    }

    static func text(for loss: SignalWatch.Loss) -> String {
        switch loss {
        case .noBeat: String(localized: "Nothing is coming through from the camera.")
        case let .cameraStopped(cause, reason):
            CameraIssue.explanation(cause: cause, reason: reason).map { String(localized: "The camera has stopped streaming. \($0)") }
                ?? String(localized: "The camera has stopped streaming.")
        case .disconnected: String(localized: "The connection to the camera was lost.")
        case .audioStopped: String(localized: "This phone’s sound was cut off (a call or another app).")
        }
    }

    private func teardown(sayingBye: Bool) {
        stopTalking()
        canTalk = false
        link?.close()
        link = nil
        videoTrack = nil
        channel?.close(sayingBye: sayingBye)
        channel = nil
        connectedAt = nil
        earlyCandidates = []
        watch.disconnected()
        refresh()
    }
}
