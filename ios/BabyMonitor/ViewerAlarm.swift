import AVFoundation
import os
import UIKit
import UserNotifications

/// Sounds generated on the fly, as 16-bit mono WAV.
enum AudioClips {
    static let rate = 22_050

    /// One second of silence.
    static let silence = wav([Int16](repeating: 0, count: rate))

    /// The chime's peak. It's made at nearly full scale and played quieter at first (`ViewerAudio`).
    static let chimePeak = 0.95

    /// The "No signal" chime, the same as on the web: 660 Hz then 880 Hz, every 4 s.
    /// Each note rises gently and falls off in a curve, without clicks.
    static let chime: Data = {
        let cycle = 4.0, peak = chimePeak, attack = 0.02
        var samples = [Int16](repeating: 0, count: Int(cycle * Double(rate)))
        let notes: [(start: Double, length: Double, hz: Double)] = [(0, 0.18, 660), (0.24, 0.3, 880)]
        for note in notes {
            let first = Int(note.start * Double(rate))
            let count = Int(note.length * Double(rate))
            let rise = max(1, Int(attack * Double(rate)))
            for i in 0..<count {
                let fall = max(0, Double(i - rise) / Double(count - 1 - rise))
                let gain = i < rise ? peak * Double(i) / Double(rise) : peak * pow(1 - fall, 2)
                let value = gain * sin(2 * .pi * note.hz * Double(i) / Double(rate))
                samples[first + i] = Int16(value * Double(Int16.max))
            }
        }
        return wav(samples)
    }()

    static func wav(_ samples: [Int16]) -> Data {
        var data = Data()
        func append<T: FixedWidthInteger>(_ value: T) { withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) } }
        let bytes = UInt32(samples.count * 2)
        data.append(contentsOf: Array("RIFF".utf8)); append(36 + bytes)
        data.append(contentsOf: Array("WAVE".utf8))
        data.append(contentsOf: Array("fmt ".utf8)); append(UInt32(16)); append(UInt16(1)); append(UInt16(1))
        append(UInt32(rate)); append(UInt32(rate * 2)); append(UInt16(2)); append(UInt16(16))
        data.append(contentsOf: Array("data".utf8)); append(bytes)
        samples.forEach { append($0) }
        return data
    }
}

/// The viewer's own sound, separate from what comes from the camera:
/// - Silence in a loop while it's open, so iOS doesn't suspend it with the screen locked (without it,
///   when the camera cut out all sound would stop and the app with it: no alarm and no reconnecting).
/// - The alarm chime, which starts gentle and grows to full scale over 30 s while nobody silences
///   it. Only the player's own volume changes, never the phone's.
/// - If a call or another app takes the audio away, since when (more than 5 s is "No signal").
/// - Whether the phone's volume is so low the alarm may not be heard.
@Observable @MainActor
final class ViewerAudio {
    private static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "audio")
    /// Below this output volume (0...1) the alarm may go unheard.
    static let lowVolume: Float = 0.3
    /// The chime starts at the level it always had (a peak of 0.35)…
    static let chimeStart = Float(0.35 / AudioClips.chimePeak)
    /// …and reaches full scale after this long.
    static let chimeRamp: TimeInterval = 30

    private(set) var stoppedSince: Date?
    /// The phone's volume is below `lowVolume`: the alarm may not be heard.
    private(set) var volumeLow = false
    private var keepAlive: AVAudioPlayer?
    private var chime: AVAudioPlayer?
    private var observers: [NSObjectProtocol] = []
    @ObservationIgnored private var volumeObservation: NSKeyValueObservation?

    func start() {
        guard keepAlive == nil else { return }
        activate()
        keepAlive = Self.player(AudioClips.silence)
        keepAlive?.play()
        // The volume buttons: KVO arrives on any thread.
        volumeObservation = AVAudioSession.sharedInstance().observe(\.outputVolume, options: [.initial, .new]) { [weak self] session, _ in
            let volume = session.outputVolume
            Task { @MainActor in self?.volumeLow = volume < Self.lowVolume }
        }
        let center = NotificationCenter.default
        observers = [
            center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
                let type = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap(AVAudioSession.InterruptionType.init)
                MainActor.assumeIsolated {
                    guard let self, let type else { return }
                    switch type {
                    case .began:
                        Self.log.info("Audio interrupted")
                        self.stoppedSince = self.stoppedSince ?? Date()
                    case .ended:
                        Self.log.info("Audio is back")
                        self.resume()
                    @unknown default:
                        break
                    }
                }
            },
            // In case the end of the interruption never arrives (it happens with some apps): when coming back to the app.
            center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    guard let self, self.stoppedSince != nil else { return }
                    self.resume()
                }
            },
        ]
    }

    func stop() {
        observers.forEach(NotificationCenter.default.removeObserver)
        observers = []
        volumeObservation?.invalidate()
        volumeObservation = nil
        volumeLow = false
        keepAlive?.stop()
        keepAlive = nil
        chime?.stop()
        chime = nil
        stoppedSince = nil
    }

    /// Starts or silences the chime, which repeats on its own every 4 s and grows louder until it's
    /// silenced or the signal comes back (then the next one starts gentle again).
    func alarm(_ on: Bool) {
        if on, chime == nil {
            chime = Self.player(AudioClips.chime)
            chime?.volume = Self.chimeStart
            chime?.play()
            chime?.setVolume(1, fadeDuration: Self.chimeRamp)
        } else if !on, let chime {
            chime.stop()
            self.chime = nil
        }
    }

    private func resume() {
        activate()
        guard keepAlive?.play() == true else { return }
        if let chime, !chime.isPlaying { chime.play() }
        stoppedSince = nil
    }

    private func activate() {
        do {
            try ViewerAudioSession.activate()
        } catch {
            Self.log.error("Can't activate audio: \(error.localizedDescription, privacy: .public)")
        }
    }

    private static func player(_ clip: Data) -> AVAudioPlayer? {
        let player = try? AVAudioPlayer(data: clip, fileTypeHint: AVFileType.wav.rawValue)
        player?.numberOfLoops = -1
        return player
    }
}

/// Local "No signal" notifications, in case the viewer is muted or iOS has closed the app.
/// - When the signal is lost with the app in the background, one right away.
/// - While there's a signal, another is scheduled 30 s ahead and keeps being postponed: if iOS
///   suspends or closes the app, nobody postpones it and it fires on its own.
/// - The camera phone is about to run out of battery or is too hot (`CameraWarning`).
/// - A sound in the baby's room (`sound`), always under the same identifier so they replace each other.
/// All are Time Sensitive, to get through a Focus and Notification Summary. That only takes effect
/// with the `com.apple.developer.usernotifications.time-sensitive` entitlement, which personal teams
/// can't sign: add it with a paid team.
@Observable @MainActor
final class SignalNotifier {
    private static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "notifications")
    private static let watchdogID = "bm.watchdog"
    private static let lostID = "bm.signal-lost"
    private static let soundID = "bm.sound"
    private static let watchdogDelay: TimeInterval = 30
    private static let refreshEvery: TimeInterval = 5

    /// Notifications are off (denied) or only delivered quietly (provisional): a "No signal" would
    /// go unnoticed with the app in the background.
    private(set) var notificationsDenied = false

    @ObservationIgnored private let center = UNUserNotificationCenter.current()
    @ObservationIgnored private var lastRefresh: Date?
    @ObservationIgnored private var activeObserver: NSObjectProtocol?

    func requestPermission() {
        Task {
            do {
                let granted = try await center.requestAuthorization(options: [.alert, .sound])
                Self.log.info("Notifications granted: \(granted, privacy: .public)")
            } catch {
                Self.log.error("Notifications: \(error.localizedDescription, privacy: .public)")
            }
            await checkSettings()
        }
        // Back from Settings: they may have been turned on (or off).
        guard activeObserver == nil else { return }
        activeObserver = NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification,
                                                                object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self else { return }
                Task { await self.checkSettings() }
            }
        }
    }

    private func checkSettings() async {
        let status = await center.notificationSettings().authorizationStatus
        notificationsDenied = status == .denied || status == .provisional
    }

    /// On every viewer tick (once a second).
    func update(live: Bool) {
        guard live else {
            if lastRefresh != nil { cancelWatchdog() }
            return
        }
        if let lastRefresh, Date().timeIntervalSince(lastRefresh) < Self.refreshEvery { return }
        lastRefresh = Date()
        center.removeDeliveredNotifications(withIdentifiers: [Self.lostID, Self.watchdogID])
        post(id: Self.watchdogID, body: String(localized: "The viewer has stopped monitoring. Open it to hear your baby again."),
             after: Self.watchdogDelay)
    }

    /// The signal was lost (a new reason): a vibration, and if the app isn't on screen, notify right away.
    func lost(_ reason: String) {
        UINotificationFeedbackGenerator().notificationOccurred(.error)
        guard UIApplication.shared.applicationState != .active else { return }
        post(id: Self.lostID, body: reason, after: nil)
    }

    /// Something about the camera phone that needs the parent before it stops the monitoring.
    enum CameraWarning: String, CaseIterable {
        /// The battery is about to run out and it isn't plugged in.
        case battery = "bm.camera-battery"
        /// It's too hot: the camera may stop.
        case heat = "bm.camera-heat"
    }

    /// A camera warning begins (the caller tells each episode once): a vibration on screen, where the
    /// banner says it.
    func began(_ warning: CameraWarning) {
        UINotificationFeedbackGenerator().notificationOccurred(.warning)
    }

    /// Notifies a camera warning if the app isn't on screen (on screen, the banner says it). Returns
    /// whether it did, so the caller notifies each episode only once.
    func notify(_ warning: CameraWarning, title: String, body: String) -> Bool {
        guard UIApplication.shared.applicationState != .active else { return false }
        post(id: warning.rawValue, title: title, body: body, after: nil)
        return true
    }

    /// The warning is over (plugged in, cooled down): its notification goes away.
    func clear(_ warning: CameraWarning) {
        center.removeDeliveredNotifications(withIdentifiers: [warning.rawValue])
    }

    /// The title of a sound alert, on screen and in notifications.
    static var soundTitle: String {
        String(localized: "Sound in the baby’s room", comment: "A sound alert: the baby may be crying or awake")
    }

    /// A sound in the baby's room (the caller decides when). On screen, a vibration (the banner says
    /// it); otherwise a notification that replaces the previous one. Returns whether it notified.
    func sound() -> Bool {
        guard UIApplication.shared.applicationState != .active else {
            UINotificationFeedbackGenerator().notificationOccurred(.warning)
            return false
        }
        post(id: Self.soundID, title: Self.soundTitle,
             body: String(localized: "It went on for a few seconds. Listen in to check on your baby."), after: nil)
        return true
    }

    /// Leaving the viewer on purpose: nothing to monitor.
    func stop() {
        if let activeObserver { NotificationCenter.default.removeObserver(activeObserver) }
        activeObserver = nil
        cancelWatchdog()
        center.removeDeliveredNotifications(withIdentifiers: [Self.lostID, Self.watchdogID, Self.soundID]
            + CameraWarning.allCases.map(\.rawValue))
    }

    private func cancelWatchdog() {
        lastRefresh = nil
        center.removePendingNotificationRequests(withIdentifiers: [Self.watchdogID])
    }

    private func post(id: String, title: String = String(localized: "No signal"), body: String, after delay: TimeInterval?) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        content.interruptionLevel = .timeSensitive
        content.threadIdentifier = id
        let trigger = delay.map { UNTimeIntervalNotificationTrigger(timeInterval: $0, repeats: false) }
        center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    }
}
