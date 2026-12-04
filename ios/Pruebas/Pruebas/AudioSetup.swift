import AVFoundation
import Foundation
import WebRTC

// Sesión de sonido de cada papel. Se llama antes de crear la fábrica de WebRTC.
enum AudioSetup {
    private static var observers: [NSObjectProtocol] = []

    // Espectador: solo reproducir, por el altavoz, sin micrófono.
    static func viewer() {
        configure(category: .playback, mode: .default, options: [])
    }

    // Cámara: graba y reproduce.
    static func camera() {
        configure(category: .playAndRecord, mode: .videoChat, options: [.defaultToSpeaker, .allowBluetooth])
    }

    private static func configure(category: AVAudioSession.Category, mode: AVAudioSession.Mode, options: AVAudioSession.CategoryOptions) {
        let config = RTCAudioSessionConfiguration.webRTC()
        config.category = category.rawValue
        config.categoryOptions = options
        config.mode = mode.rawValue
        RTCAudioSessionConfiguration.setWebRTC(config)

        let session = RTCAudioSession.sharedInstance()
        session.lockForConfiguration()
        do {
            try session.setConfiguration(config)
            try session.setActive(true)
        } catch {
            Log.shared.add("Sonido: error al configurar la sesión: \(error)")
        }
        session.unlockForConfiguration()
        Log.shared.add("Sonido: categoría \(AVAudioSession.sharedInstance().category.rawValue), modo \(AVAudioSession.sharedInstance().mode.rawValue), \(route())")
        Log.shared.add("Sonido: permiso de micrófono \(micPermission())")
        watch()
    }

    static func route() -> String {
        let outputs = AVAudioSession.sharedInstance().currentRoute.outputs.map { $0.portType.rawValue }
        let inputs = AVAudioSession.sharedInstance().currentRoute.inputs.map { $0.portType.rawValue }
        return "salida \(outputs) entrada \(inputs)"
    }

    static func micPermission() -> String {
        switch AVAudioSession.sharedInstance().recordPermission {
        case .undetermined: return "sin pedir"
        case .denied: return "denegado"
        case .granted: return "concedido"
        @unknown default: return "desconocido"
        }
    }

    // Interrupciones (llamadas) y cambios de ruta, con la hora.
    private static func watch() {
        guard observers.isEmpty else { return }
        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { note in
            let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt ?? 99
            let type = AVAudioSession.InterruptionType(rawValue: raw)
            let text = type == .began ? "empieza" : type == .ended ? "termina" : "tipo \(raw)"
            var extra = ""
            if let options = note.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt {
                extra = AVAudioSession.InterruptionOptions(rawValue: options).contains(.shouldResume) ? " (debería reanudarse)" : ""
            }
            Log.shared.add("Sonido: interrupción \(text)\(extra); \(route())")
        })
        observers.append(center.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { note in
            let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt ?? 99
            Log.shared.add("Sonido: cambio de ruta (motivo \(raw)); categoría \(AVAudioSession.sharedInstance().category.rawValue); \(route()); micrófono \(micPermission())")
        })
        observers.append(center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: .main) { _ in
            Log.shared.add("Sonido: los servicios de sonido se han reiniciado")
        })
    }
}
