@preconcurrency import AVFoundation
import BabyMonitorKit
import os
import UIKit
import WebRTC

/// Camera mode: capture, Bonjour advertising, and one WebRTC connection per viewer.
@Observable @MainActor
final class CameraController {
    /// The picture. Sound is separate (WebRTC handles the microphone) and carries on even if the picture stops.
    enum Capture: Equatable {
        case starting
        case running
        /// No picture: the app is in the background or locked, another app has the camera, overheating…
        case stopped(CameraIssue)
    }

    private(set) var capture: Capture = .starting
    /// A call or another app has taken the microphone: nothing reaches the viewers.
    private(set) var microphoneInterrupted = false
    @ObservationIgnored private var microphoneInterruptedSince: Date?
    /// What was requested (here or from a viewer) and what the camera actually applied.
    private(set) var nightRequested = UserDefaults.standard.bool(forKey: CameraController.nightKey)
    private(set) var nightApplied = false
    private(set) var viewers = 0
    private(set) var position: AVCaptureDevice.Position = .back
    /// A network or advertising problem, for the notice below the pills.
    private(set) var networkProblem: Problem?
    /// Access to the camera or the microphone is turned off in Settings.
    private(set) var cameraDenied = false
    private(set) var microphoneDenied = false
    /// Look for another camera's QR code even with viewers connected ("Watch Another Camera…").
    /// Switching then asks first.
    var scanRequested = false
    /// This phone's battery level (0–100), nil if iOS doesn't know it; whether it's plugged in (charging
    /// or full); and how hot it is. They go to the viewers in every heartbeat: the phone runs all night.
    private(set) var battery: Int?
    private(set) var charging: Bool?
    private(set) var thermal: ThermalState = .nominal
    /// Low battery and no charger: plug it in so it lasts the night.
    var batteryLow: Bool {
        guard let battery else { return false }
        return battery <= Beat.lowBattery && charging != true
    }
    /// Too hot: the camera may stop.
    var overheating: Bool { thermal.isHot }
    /// What's playing on this phone, requested by a viewer.
    let lullaby = LullabyPlayer()
    /// The camera saw another camera's QR code (with no viewers of its own): this phone switches to watching it.
    var onScannedKey: ((HouseKey) -> Void)?

    let capturer: RTCCameraVideoCapturer
    private let house: HouseKey
    private let deviceID: String
    private let videoTrack: RTCVideoTrack
    private let audioTrack: RTCAudioTrack
    private let advertiser: CameraAdvertiser
    private var peers: [ObjectIdentifier: Viewer] = [:]
    private var beatTimer: Timer?
    private var observers: [NSObjectProtocol] = []
    private var running = false
    private var device: AVCaptureDevice?
    /// Battery monitoring as it was before camera mode turned it on, to give it back on stopping.
    private var batteryMonitoringWas = false
    private let keepAlive = BackgroundKeepAlive()
    /// The latest frame, for the small snapshots viewers ask for.
    private let frames = FrameTap()
    private let scanner = AVCaptureMetadataOutput()
    private let scanDelegate = ScanDelegate()
    private static let nightKey = "bm.night"
    private static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "camera")

    /// A viewer: its channel and, once it has said hello, its WebRTC connection.
    private final class Viewer {
        let channel: ControlChannel
        var link: PeerLink?
        init(channel: ControlChannel) { self.channel = channel }
    }

    init(house: HouseKey, deviceID: String) {
        self.house = house
        self.deviceID = deviceID
        let factory = RTC.cameraFactory
        let source = factory.videoSource()
        capturer = RTCCameraVideoCapturer(delegate: source)
        videoTrack = factory.videoTrack(with: source, trackId: "video0")
        audioTrack = factory.audioTrack(with: factory.audioSource(with: RTC.microphoneConstraints), trackId: "audio0")
        advertiser = CameraAdvertiser(house: house)
        videoTrack.add(frames)
    }

    func start() {
        guard !running else { return }
        running = true
        UIApplication.shared.isIdleTimerDisabled = true
        batteryMonitoringWas = UIDevice.current.isBatteryMonitoringEnabled
        UIDevice.current.isBatteryMonitoringEnabled = true
        readPower()
        checkPermissions()
        observeCaptureSession()
        startCapture()

        advertiser.onState = { [weak self] state in
            guard let self else { return }
            switch state {
            case .advertising: networkProblem = nil
            case .duplicate: networkProblem = Problem(text: String(localized: "Another camera is already streaming with the same QR code."))
            case let .failed(error):
                Self.log.error("Advertising failed: \(error, privacy: .public)")
                networkProblem = Self.networkProblem(error)
            }
        }
        advertiser.onChannel = { [weak self] channel in self?.accept(channel) }
        lullaby.onChange = { [weak self] in self?.sendBeats() }
        advertiser.start()

        beatTimer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.checkCapture()
                self?.sendBeats()
            }
        }
    }

    func stop() {
        guard running else { return }
        running = false
        beatTimer?.invalidate()
        beatTimer = nil
        advertiser.stop()
        for viewer in peers.values {
            viewer.link?.close()
            viewer.channel.close(sayingBye: true)
        }
        peers = [:]
        viewers = 0
        observers.forEach(NotificationCenter.default.removeObserver)
        observers = []
        keepAlive.stop()
        lullaby.onChange = nil
        lullaby.stop()
        scanDelegate.onCode = nil
        capturer.captureSession.removeOutput(scanner)
        capturer.stopCapture()
        device = nil
        nightApplied = false
        UIDevice.current.isBatteryMonitoringEnabled = batteryMonitoringWas
        UIApplication.shared.isIdleTimerDisabled = false
    }

    func flip() {
        position = position == .back ? .front : .back
        startCapture()
    }

    /// The last tap wins, here or on any viewer. Everyone sees what was applied in the heartbeat.
    func setNight(_ on: Bool) {
        nightRequested = on
        UserDefaults.standard.set(on, forKey: Self.nightKey)
        applyNight()
        sendBeats()
    }

    private func applyNight() {
        guard let device, capture == .running else {
            nightApplied = false
            return
        }
        let accepted = NightMode.apply(nightRequested, to: device)
        nightApplied = accepted && nightRequested
    }

    /// A raw network error (logged) in plain words, with what to do about it.
    private static func networkProblem(_ error: String) -> Problem {
        // kDNSServiceErr_PolicyDenied: local network access is off for this app.
        if error.contains("-65570") || error.contains("PolicyDenied") {
            return Problem(text: String(localized: "Local network access is off, so viewers can’t find this camera. Turn it on in Settings › Privacy & Security › Local Network."),
                           opensSettings: true)
        }
        return Problem(text: String(localized: "Viewers can’t reach this camera on the Wi-Fi right now. Check that Wi-Fi is on. The app keeps trying on its own."))
    }

    /// Permissions can change in Settings while the app is in the background.
    private func checkPermissions() {
        cameraDenied = [.denied, .restricted].contains(AVCaptureDevice.authorizationStatus(for: .video))
        microphoneDenied = [.denied, .restricted].contains(AVCaptureDevice.authorizationStatus(for: .audio))
    }

    // MARK: Capture

    private func startCapture() {
        checkPermissions()
        if cameraDenied {
            capture = .stopped(.cameraDenied)
            nightApplied = false
            sendBeats()
            return
        }
        guard let device = RTCCameraVideoCapturer.captureDevices().first(where: { $0.position == position })
            ?? RTCCameraVideoCapturer.captureDevices().first,
            let format = Self.bestFormat(for: device)
        else {
            capture = .stopped(.noCamera)
            return
        }
        capture = .starting
        nightApplied = false
        let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
        Self.log.info("Format: \(size.width, privacy: .public)×\(size.height, privacy: .public), binned \(format.isVideoBinned, privacy: .public), max ISO \(format.maxISO, privacy: .public)")
        capturer.startCapture(with: device, format: format, fps: 30) { [weak self] error in
            DispatchQueue.main.async {
                guard let self else { return }
                Self.log.info("Camera opened: \(error == nil ? "yes" : "no", privacy: .public)")
                if let error {
                    Self.log.error("Couldn't open the camera: \(error.localizedDescription, privacy: .public)")
                    self.checkPermissions()
                    self.capture = .stopped(self.cameraDenied ? .cameraDenied : .cameraUnavailable)
                } else {
                    self.device = device
                    self.capture = .running
                    self.applyNight()
                    self.startScanning()
                }
                self.sendBeats()
            }
        }
    }

    /// Looks for QR codes in the same capture that's being streamed (it doesn't open the camera again).
    /// Only used with no viewers: a camera that's monitoring doesn't switch modes because a QR code
    /// passes in front of it.
    private func startScanning() {
        let session = capturer.captureSession
        if !session.outputs.contains(scanner) {
            session.beginConfiguration()
            if session.canAddOutput(scanner) { session.addOutput(scanner) }
            session.commitConfiguration()
        }
        guard scanner.availableMetadataObjectTypes.contains(.qr) else { return }
        scanner.metadataObjectTypes = [.qr]
        scanDelegate.onCode = { [weak self] code in
            MainActor.assumeIsolated {
                guard let self, self.running, self.viewers == 0 || self.scanRequested, let key = PairingLink.key(from: code), key != self.house else { return }
                Self.log.info("Another camera's QR code: switching to viewer")
                self.scanRequested = false
                self.onScannedKey?(key)
            }
        }
        scanner.setMetadataObjectsDelegate(scanDelegate, queue: .main)
    }

    /// Capture notifications can arrive out of order (on unlock, the return to the foreground and the
    /// end of the interruption arrive almost together, and each one reopens the camera). On every
    /// heartbeat the real session is checked and what's reported is corrected.
    private func checkCapture() {
        checkPermissions()
        recoverMicrophone()
        let session = capturer.captureSession
        let working = session.isRunning && !session.isInterrupted
        switch capture {
        case .stopped where working && device != nil:
            Self.log.info("Capture is running although it was marked stopped: correcting")
            capture = .running
            applyNight()
        case .stopped where !working && UIApplication.shared.applicationState == .active && Self.cameraUsable:
            Self.log.info("Capture stopped in the foreground: reopening")
            startCapture()
        case .running where !working && UIApplication.shared.applicationState == .active:
            Self.log.info("The capture session stopped: reopening")
            startCapture()
        default:
            break
        }
    }

    /// After a call iOS doesn't always send the end of the interruption, and in the background (the
    /// camera is usually locked at night) nothing else would bring the microphone back: the viewers
    /// would stay on "No signal" until someone opened the camera. So, while interrupted, try to take
    /// the audio session back now and then. That fails while the call lasts; once it works, the end
    /// of the interruption is announced as iOS would have, which makes WebRTC restart the microphone.
    private func recoverMicrophone() {
        guard microphoneInterrupted, let since = microphoneInterruptedSince,
              Date().timeIntervalSince(since) >= Self.microphoneRetryAfter else { return }
        do {
            try AVAudioSession.sharedInstance().setActive(true)
        } catch {
            return // Still taken (the call goes on).
        }
        Self.log.info("Took the audio session back after an interruption with no end notice")
        NotificationCenter.default.post(name: AVAudioSession.interruptionNotification,
                                        object: AVAudioSession.sharedInstance(),
                                        userInfo: [AVAudioSessionInterruptionTypeKey: AVAudioSession.InterruptionType.ended.rawValue,
                                                   AVAudioSessionInterruptionOptionKey: AVAudioSession.InterruptionOptions.shouldResume.rawValue])
    }

    private static let microphoneRetryAfter: TimeInterval = 4

    // MARK: Power

    /// Reads the battery and the temperature. Cheap: done on every heartbeat as well as on each change.
    /// Only what changed is written, so the screen isn't redrawn every 2 s for nothing.
    private func readPower() {
        let device = UIDevice.current
        // -1 while unknown (battery monitoring just turned on, the Simulator).
        let battery = device.batteryLevel < 0 ? nil : min(100, max(0, Int((device.batteryLevel * 100).rounded())))
        let charging: Bool? = switch device.batteryState {
        case .charging, .full: true
        case .unplugged: false
        case .unknown: nil
        @unknown default: nil
        }
        let thermal: ThermalState = switch ProcessInfo.processInfo.thermalState {
        case .nominal: .nominal
        case .fair: .fair
        case .serious: .serious
        case .critical: .critical
        @unknown default: .nominal
        }
        if battery != self.battery { self.battery = battery }
        if charging != self.charging { self.charging = charging }
        if thermal != self.thermal { self.thermal = thermal }
    }

    /// There's a camera and permission to use it: otherwise retrying is pointless.
    private static var cameraUsable: Bool {
        AVCaptureDevice.authorizationStatus(for: .video) == .authorized && !RTCCameraVideoCapturer.captureDevices().isEmpty
    }

    /// 1920×1080 at 30 fps, preferably "binned" (it combines neighboring pixels: much more light per
    /// pixel, which matters most in the dark). If there's none, the closest to that size.
    private static func bestFormat(for device: AVCaptureDevice) -> AVCaptureDevice.Format? {
        let formats = RTCCameraVideoCapturer.supportedFormats(for: device).filter { format in
            format.videoSupportedFrameRateRanges.contains { $0.maxFrameRate >= 30 }
        }
        // "binned" only counts from 720p up: never in exchange for a tiny picture.
        func binned(_ format: AVCaptureDevice.Format) -> Bool {
            format.isVideoBinned && CMVideoFormatDescriptionGetDimensions(format.formatDescription).height >= 720
        }
        return formats.min { a, b in
            if binned(a) != binned(b) { return binned(a) }
            return distance(a) < distance(b)
        }
    }

    private static func distance(_ format: AVCaptureDevice.Format) -> Int {
        let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
        return abs(Int(size.width) * Int(size.height) - 1920 * 1080)
    }

    /// If capture is interrupted (a call, another app using the camera, multitasking) or fails, the
    /// viewers are told in the heartbeat and it's reopened as soon as possible.
    private func observeCaptureSession() {
        let session = capturer.captureSession
        let center = NotificationCenter.default
        observers = [
            center.addObserver(forName: AVCaptureSession.wasInterruptedNotification, object: session, queue: .main) { [weak self] note in
                let code = note.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int
                Self.log.info("Capture interrupted (\(code ?? -1, privacy: .public))")
                MainActor.assumeIsolated {
                    self?.capture = .stopped(Self.issue(code.flatMap(AVCaptureSession.InterruptionReason.init)))
                    self?.nightApplied = false
                    self?.sendBeats()
                }
            },
            center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
                let type = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap(AVAudioSession.InterruptionType.init)
                MainActor.assumeIsolated {
                    guard let self, let type else { return }
                    Self.log.info("Microphone interruption \(type == .began ? "began" : "ended", privacy: .public)")
                    self.microphoneInterrupted = type == .began
                    self.microphoneInterruptedSince = type == .began ? Date() : nil
                    self.sendBeats()
                }
            },
            // WebRTC treats becoming active as the end of an interruption (iOS doesn't always send
            // `.ended`, e.g. after a phone call) and restarts the microphone: so do we.
            center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    guard let self, self.microphoneInterrupted else { return }
                    Self.log.info("Active again after a microphone interruption: treating it as ended")
                    self.microphoneInterrupted = false
                    self.microphoneInterruptedSince = nil
                    self.sendBeats()
                }
            },
            // Battery and heat: the viewers hear about a change straight away, not on the next heartbeat.
            center.addObserver(forName: UIDevice.batteryLevelDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.powerChanged() }
            },
            center.addObserver(forName: UIDevice.batteryStateDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.powerChanged() }
            },
            center.addObserver(forName: ProcessInfo.thermalStateDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.powerChanged() }
            },
            center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.keepAlive.start() }
            },
            center.addObserver(forName: AVCaptureSession.interruptionEndedNotification, object: session, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.startCapture() }
            },
            center.addObserver(forName: AVCaptureSession.runtimeErrorNotification, object: session, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    self?.capture = .stopped(.cameraFailed)
                    self?.sendBeats()
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self?.startCapture() }
                }
            },
            center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    guard let self, self.running else { return }
                    self.keepAlive.stop()
                    self.advertiser.ensureListening()
                    if self.capture != .running { self.startCapture() }
                }
            },
        ]
    }

    private func powerChanged() {
        let before = (battery, charging, thermal)
        readPower()
        if before != (battery, charging, thermal) {
            Self.log.info("Power: battery \(self.battery ?? -1, privacy: .public), charging \(self.charging.map(String.init) ?? "?", privacy: .public), thermal \(self.thermal.rawValue, privacy: .public)")
            sendBeats()
        }
    }

    private static func issue(_ reason: AVCaptureSession.InterruptionReason?) -> CameraIssue {
        switch reason {
        case .videoDeviceNotAvailableInBackground: .background
        case .videoDeviceInUseByAnotherClient: .cameraInUse
        case .videoDeviceNotAvailableWithMultipleForegroundApps: .splitView
        case .videoDeviceNotAvailableDueToSystemPressure: .overheated
        default: .cameraInterrupted
        }
    }

    // MARK: Viewers

    private func accept(_ channel: ControlChannel) {
        guard running else {
            channel.close()
            return
        }
        let viewer = Viewer(channel: channel)
        let key = ObjectIdentifier(channel)
        peers[key] = viewer
        channel.onMessage = { [weak self] message in self?.handle(message, from: key) }
        channel.onClose = { [weak self] _ in self?.drop(key) }
        channel.start()
        channel.send(.hello(Hello(role: .camera, id: deviceID)))
    }

    private func handle(_ message: Message, from key: ObjectIdentifier) {
        guard let viewer = peers[key] else { return }
        switch message {
        case let .hello(hello):
            guard viewer.link == nil else { return }
            // A different version: it gets our `hello` (already sent) and is closed; the viewer reports it.
            guard hello.role == .viewer, hello.version == protocolVersion,
                  let link = PeerLink(channel: viewer.channel, factory: RTC.cameraFactory)
            else {
                viewer.channel.close(sayingBye: true)
                return
            }
            link.addTracks(video: videoTrack, audio: audioTrack)
            link.onIceState = { [weak self] state in
                if state == .failed { self?.peers[key]?.channel.close() }
            }
            link.onFailure = { [weak self] in self?.peers[key]?.channel.close() }
            viewer.link = link
            link.makeOffer()
            updateViewers()
            sendBeats()
        case let .answer(sdp):
            viewer.link?.acceptAnswer(sdp)
        case let .candidate(candidate):
            viewer.link?.addRemoteCandidate(candidate)
        case .bye:
            viewer.channel.close()
        case let .night(on):
            setNight(on)
        case .snapshot(nil):
            sendSnapshot(to: viewer.channel)
        case let .lullaby(id):
            // An unknown identifier (from a newer version) doesn't stop what's playing.
            if let id, Lullaby(rawValue: id) == nil { return }
            lullaby.play(id.flatMap(Lullaby.init))
        case .offer, .beat, .snapshot, .unknown:
            break
        }
    }

    /// A small snapshot of what's showing now (with no picture, nothing: the viewer already knows from the heartbeat).
    private func sendSnapshot(to channel: ControlChannel) {
        guard capture == .running, let frame = frames.latest else { return }
        Task {
            let jpeg = await Task.detached { FrameImage.jpeg(frame, maxSide: 480, quality: 0.6) }.value
            guard let jpeg else { return }
            channel.send(.snapshot(jpeg))
        }
    }

    private func drop(_ key: ObjectIdentifier) {
        peers.removeValue(forKey: key)?.link?.close()
        updateViewers()
        sendBeats()
    }

    private func updateViewers() {
        viewers = peers.values.filter { $0.link != nil }.count
    }

    private func sendBeats() {
        // With no picture but with the microphone, it keeps streaming: the viewer hears it and says
        // there's no picture. With no microphone, nothing arrives: that really is stopping, and the
        // viewer raises the alarm.
        // The cause is a code each viewer shows in its own language; the text, in this phone's language,
        // is only for viewers that don't know the code.
        readPower()
        let issue: CameraIssue? = if microphoneInterrupted {
            .microphoneInterrupted
        } else if case let .stopped(why) = capture {
            why
        } else {
            nil
        }
        let beat = Beat(
            streaming: !microphoneInterrupted,
            video: capture == .running,
            viewers: viewers,
            night: nightApplied,
            reason: issue?.localizedSentence,
            cause: issue?.rawValue,
            lullaby: lullaby.playing?.rawValue,
            battery: battery,
            charging: charging,
            thermal: thermal.rawValue
        )
        for viewer in peers.values where viewer.link != nil {
            viewer.channel.send(.beat(beat))
        }
    }
}

/// Receives the QR codes the camera sees (on the main thread).
private final class ScanDelegate: NSObject, AVCaptureMetadataOutputObjectsDelegate {
    var onCode: ((String) -> Void)?

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject],
                        from connection: AVCaptureConnection) {
        for case let code as AVMetadataMachineReadableCodeObject in objects {
            if let value = code.stringValue { onCode?(value) }
        }
    }
}
