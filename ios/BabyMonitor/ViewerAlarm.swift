import AVFoundation
import os
import UIKit
import UserNotifications

/// Sonidos hechos al vuelo, en WAV de 16 bits mono.
enum AudioClips {
    private static let rate = 22_050

    /// Un segundo de silencio.
    static let silence = wav([Int16](repeating: 0, count: rate))

    /// El timbre de "Sin señal", el mismo que en la web: 660 Hz y luego 880 Hz, cada 4 s.
    /// Cada nota sube suave y baja en curva, sin chasquidos.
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

    private static func wav(_ samples: [Int16]) -> Data {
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

/// El sonido propio del espectador, aparte del que llega de la cámara:
/// - Silencio en bucle mientras está abierto, para que iOS no lo suspenda con la pantalla bloqueada
///   (sin él, al cortarse la cámara se pararía todo el sonido y la app con él: ni alarma ni reconexión).
/// - El timbre de la alarma.
/// - Si una llamada u otra app le quita el sonido, desde cuándo (más de 5 s es "Sin señal").
@Observable @MainActor
final class ViewerAudio {
    private static let log = Logger(subsystem: "com.manupm87.babymonitor", category: "audio")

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
                        Self.log.info("Sonido interrumpido")
                        self.stoppedSince = self.stoppedSince ?? Date()
                    case .ended:
                        Self.log.info("Vuelve el sonido")
                        self.resume()
                    @unknown default:
                        break
                    }
                }
            },
            // Por si el fin de la interrupción no llega (pasa con algunas apps): al volver a la app.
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

    /// Hace sonar o calla el timbre, que se repite solo cada 4 s.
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
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
            try AVAudioSession.sharedInstance().setActive(true)
        } catch {
            Self.log.error("No se puede activar el sonido: \(error.localizedDescription, privacy: .public)")
        }
    }

    private static func player(_ clip: Data) -> AVAudioPlayer? {
        let player = try? AVAudioPlayer(data: clip, fileTypeHint: AVFileType.wav.rawValue)
        player?.numberOfLoops = -1
        return player
    }
}

/// Notificaciones locales de "Sin señal", por si el espectador está en silencio o iOS ha cerrado la app.
/// - Al perder la señal con la app en segundo plano, una al momento.
/// - Mientras hay señal se programa otra para dentro de 30 s, que se va aplazando: si iOS suspende o
///   cierra la app, nadie la aplaza y salta sola.
@MainActor
final class SignalNotifier {
    private static let watchdogID = "bm.vigia"
    private static let lostID = "bm.sin-senal"
    private static let watchdogDelay: TimeInterval = 30
    private static let refreshEvery: TimeInterval = 5

    private let center = UNUserNotificationCenter.current()
    private var lastRefresh: Date?

    func requestPermission() {
        center.requestAuthorization(options: [.alert, .sound]) { _, _ in }
    }

    /// En cada segundo del espectador.
    func update(live: Bool) {
        guard live else {
            if lastRefresh != nil { cancelWatchdog() }
            return
        }
        if let lastRefresh, Date().timeIntervalSince(lastRefresh) < Self.refreshEvery { return }
        lastRefresh = Date()
        center.removeDeliveredNotifications(withIdentifiers: [Self.lostID, Self.watchdogID])
        post(id: Self.watchdogID, body: "El espectador ha dejado de vigilar. Ábrelo para volver a oír al bebé.",
             after: Self.watchdogDelay)
    }

    /// La señal se ha perdido (un motivo nuevo). Si la app no está a la vista, se avisa ya.
    func lost(_ reason: String) {
        guard UIApplication.shared.applicationState != .active else { return }
        post(id: Self.lostID, body: reason, after: nil)
    }

    /// Se sale del espectador a propósito: nada que vigilar.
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
        content.title = "Sin señal"
        content.body = body
        content.sound = .default
        let trigger = delay.map { UNTimeIntervalNotificationTrigger(timeInterval: $0, repeats: false) }
        center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    }
}
