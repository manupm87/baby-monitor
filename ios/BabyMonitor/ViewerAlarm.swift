import AVFoundation
import os
import UIKit
import UserNotifications

/// Sounds generated on the fly, as 16-bit mono WAV.
enum AudioClips {
    static let rate = 22_050

    /// One second of silence.
    static let silence = wav([Int16](repeating: 0, count: rate))

    /// The "No signal" chime, the same as on the web: 660 Hz then 880 Hz, every 4 s.
    /// Each note rises gently and falls off in a curve, without clicks.
    static let chime: Data = {
        let cycle = 4.0, peak = 0.35, attack = 0.02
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
/// - The alarm chime.
/// - If a call or another app takes the audio away, since when (more than 5 s is "No signal").
@Observable @MainActor
final class ViewerAudio {
    private static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "audio")

    private(set) var stoppedSince: Date?
    private var keepAlive: AVAudioPlayer?
    private var chime: AVAudioPlayer?
    private var observers: [NSObjectProtocol] = []

    func start() {
        guard keepAlive == nil else { return }
        activate()
        keepAlive = Self.player(AudioClips.silence)
        keepAlive?.play()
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
        keepAlive?.stop()
        keepAlive = nil
        chime?.stop()
        chime = nil
        stoppedSince = nil
    }

    /// Starts or silences the chime, which repeats on its own every 4 s.
    func alarm(_ on: Bool) {
        if on, chime == nil {
            chime = Self.player(AudioClips.chime)
            chime?.play()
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
@MainActor
final class SignalNotifier {
    private static let watchdogID = "bm.watchdog"
    private static let lostID = "bm.signal-lost"
    private static let watchdogDelay: TimeInterval = 30
    private static let refreshEvery: TimeInterval = 5

    private let center = UNUserNotificationCenter.current()
    private var lastRefresh: Date?

    func requestPermission() {
        center.requestAuthorization(options: [.alert, .sound]) { _, _ in }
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

    /// The signal was lost (a new reason). If the app isn't on screen, notify right away.
    func lost(_ reason: String) {
        guard UIApplication.shared.applicationState != .active else { return }
        post(id: Self.lostID, body: reason, after: nil)
    }

    /// Leaving the viewer on purpose: nothing to monitor.
    func stop() {
        cancelWatchdog()
        center.removeDeliveredNotifications(withIdentifiers: [Self.lostID, Self.watchdogID])
    }

    private func cancelWatchdog() {
        lastRefresh = nil
        center.removePendingNotificationRequests(withIdentifiers: [Self.watchdogID])
    }

    private func post(id: String, body: String, after delay: TimeInterval?) {
        let content = UNMutableNotificationContent()
        content.title = String(localized: "No signal")
        content.body = body
        content.sound = .default
        let trigger = delay.map { UNTimeIntervalNotificationTrigger(timeInterval: $0, repeats: false) }
        center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    }
}
