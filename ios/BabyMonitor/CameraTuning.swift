import AVFoundation
import WebRTC

/// Modo noche: cada fotograma recibe más luz.
/// - La exposición automática puede alargarse hasta 1/5 s (5 fotogramas por segundo con poca luz;
///   con luz sigue hasta 15).
/// - Se sube el objetivo de exposición (+1,5 EV, o lo que admita la cámara).
/// - El realce de poca luz del sistema, en las cámaras que lo tienen.
/// No es visión nocturna: sin nada de luz, no se ve.
enum NightMode {
    /// Aplica o quita el modo noche. Devuelve si la cámara lo ha aceptado.
    static func apply(_ on: Bool, to device: AVCaptureDevice) -> Bool {
        do {
            try device.lockForConfiguration()
        } catch {
            return false
        }
        defer { device.unlockForConfiguration() }

        let ranges = device.activeFormat.videoSupportedFrameRateRanges
        let slowestRate = ranges.map(\.minFrameRate).min() ?? 30
        let fastestRate = ranges.map(\.maxFrameRate).max() ?? 30
        if device.isLowLightBoostSupported {
            device.automaticallyEnablesLowLightBoostWhenAvailable = on
        }
        if on {
            let slowest = max(slowestRate, 5)
            device.activeVideoMinFrameDuration = CMTime(value: 1, timescale: CMTimeScale(min(15, fastestRate)))
            device.activeVideoMaxFrameDuration = CMTime(value: 1, timescale: CMTimeScale(slowest))
            if device.isExposureModeSupported(.continuousAutoExposure) {
                device.exposureMode = .continuousAutoExposure
            }
            device.setExposureTargetBias(min(1.5, device.maxExposureTargetBias))
        } else {
            let normal = CMTime(value: 1, timescale: CMTimeScale(min(30, fastestRate)))
            device.activeVideoMinFrameDuration = normal
            device.activeVideoMaxFrameDuration = normal
            device.setExposureTargetBias(0)
        }
        return true
    }
}

/// Mantiene viva la app de la cámara en segundo plano: reproduce silencio en bucle.
/// iOS solo deja seguir en segundo plano a una app con audio activo; mientras un espectador está
/// conectado ya lo hay (el micrófono), pero sin espectadores la app se suspendería y dejaría de
/// escuchar en la wifi: nadie podría conectarse hasta volver a abrirla.
@MainActor
final class BackgroundKeepAlive {
    private var player: AVAudioPlayer?

    func start() {
        guard player == nil else { return }
        let session = RTCAudioSession.sharedInstance()
        session.lockForConfiguration()
        try? session.setConfiguration(RTCAudioSessionConfiguration.webRTC(), active: true)
        session.unlockForConfiguration()
        guard let player = try? AVAudioPlayer(data: AudioClips.silence, fileTypeHint: AVFileType.wav.rawValue) else { return }
        player.numberOfLoops = -1
        player.play()
        self.player = player
    }

    func stop() {
        player?.stop()
        player = nil
    }
}
