import AVFoundation
import Foundation
import UserNotifications

// Alarma del espectador: un tono en bucle y un aviso local "Sin señal".
enum Alarm {
    private static var player: AVAudioPlayer?
    // Debe sonar: entre start() y stop() (o "Silenciar alarma").
    private static var wanted = false
    private static let presenter = NotificationPresenter()

    // Pide permiso de avisos (al entrar al espectador).
    static func prepare() {
        let center = UNUserNotificationCenter.current()
        center.delegate = presenter
        center.requestAuthorization(options: [.alert, .sound]) { granted, error in
            Log.shared.add("Avisos: permiso \(granted ? "concedido" : "no concedido")\(error.map { " (\($0))" } ?? "")")
        }
    }

    static func start() {
        wanted = true
        if player == nil {
            do {
                let player = try AVAudioPlayer(data: tone())
                player.numberOfLoops = -1
                player.prepareToPlay()
                self.player = player
            } catch {
                Log.shared.add("Alarma: no se pudo crear el reproductor: \(error)")
            }
        }
        let playing = player?.play() ?? false
        Log.shared.add("Alarma: empieza (suena=\(playing)); \(AudioSetup.route())")

        let content = UNMutableNotificationContent()
        content.title = "Sin señal"
        content.body = "La cámara no responde."
        content.sound = .default
        let request = UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request) { error in
            Log.shared.add("Alarma: aviso local \(error.map { "con error \($0)" } ?? "entregado al sistema")")
        }
    }

    // Tras cerrar WebRTC (que puede desactivar la sesión de sonido): reactiva la sesión y, si el
    // tono se ha parado, lo vuelve a poner. Lo apunta todo.
    static func ensurePlaying() {
        guard wanted, let player else { return }
        do {
            try AVAudioSession.sharedInstance().setActive(true)
        } catch {
            Log.shared.add("Alarma: no se pudo reactivar la sesión de sonido: \(error)")
        }
        if player.isPlaying {
            Log.shared.add("Alarma: sigue sonando tras cerrar la conexión; \(AudioSetup.route())")
        } else {
            let playing = player.play()
            Log.shared.add("Alarma: se había parado al cerrar la conexión; vuelve a sonar=\(playing)")
        }
    }

    static func stop() {
        wanted = false
        guard let player, player.isPlaying else { return }
        player.stop()
        player.currentTime = 0
        Log.shared.add("Alarma: para")
    }

    // Tono de 880 Hz, 0,4 s sonando y 0,4 s en silencio, en WAV de 16 bits.
    private static func tone() -> Data {
        let rate = 44_100
        var samples: [Int16] = []
        for i in 0..<(rate * 8 / 10) {
            let on = i < rate * 4 / 10
            let t = Double(i) / Double(rate)
            samples.append(on ? Int16(sin(2 * Double.pi * 880 * t) * 12_000) : 0)
        }
        var data = Data()
        func text(_ s: String) { data.append(contentsOf: Array(s.utf8)) }
        func u32(_ v: UInt32) { withUnsafeBytes(of: v.littleEndian) { data.append(contentsOf: $0) } }
        func u16(_ v: UInt16) { withUnsafeBytes(of: v.littleEndian) { data.append(contentsOf: $0) } }
        text("RIFF")
        u32(UInt32(36 + samples.count * 2))
        text("WAVE")
        text("fmt ")
        u32(16)
        u16(1) // PCM
        u16(1) // mono
        u32(UInt32(rate))
        u32(UInt32(rate * 2))
        u16(2)
        u16(16)
        text("data")
        u32(UInt32(samples.count * 2))
        for sample in samples {
            u16(UInt16(bitPattern: sample))
        }
        return data
    }
}

// Enseña el aviso también con la app delante.
final class NotificationPresenter: NSObject, UNUserNotificationCenterDelegate {
    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound])
    }
}
