import Foundation

/// Lo que el espectador sabe de la señal de la cámara, a partir de los latidos.
/// Un corte nunca debe parecer "el bebé duerme": tras haber visto la cámara, cualquier
/// silencio de más de 8 s es una pérdida, no una búsqueda.
public struct SignalWatch: Sendable {
    public static let beatTimeout: TimeInterval = 8

    public enum Loss: Equatable, Sendable {
        case noBeat
        case cameraStopped(reason: String?)
        case disconnected
        /// El sonido de este dispositivo lleva 5 s cortado (una llamada, Siri, otra app).
        case audioStopped
    }

    public enum Status: Equatable, Sendable {
        /// Aún no ha visto la cámara en esta sesión.
        case searching
        case live(Beat)
        case lost(Loss)
    }

    public private(set) var lastBeat: Beat?
    private var lastBeatAt: Date?
    private var everConnected = false

    public init() {}

    public mutating func beat(_ beat: Beat, at time: Date) {
        lastBeat = beat
        lastBeatAt = time
        everConnected = true
    }

    /// El canal de control se ha cerrado.
    public mutating func disconnected() {
        lastBeat = nil
        lastBeatAt = nil
    }

    /// Cuánto puede estar cortado el sonido de este dispositivo antes de dar la señal por perdida.
    public static let audioTimeout: TimeInterval = 5

    /// - Parameter audioStoppedSince: desde cuándo está cortado el sonido de este dispositivo, si lo está.
    public func status(at now: Date, audioStoppedSince: Date? = nil) -> Status {
        let status = signalStatus(at: now)
        if case .live = status, let since = audioStoppedSince, now.timeIntervalSince(since) >= Self.audioTimeout {
            return .lost(.audioStopped)
        }
        return status
    }

    private func signalStatus(at now: Date) -> Status {
        guard let beat = lastBeat, let at = lastBeatAt else {
            return everConnected ? .lost(.disconnected) : .searching
        }
        if now.timeIntervalSince(at) > Self.beatTimeout { return .lost(.noBeat) }
        if !beat.streaming { return .lost(.cameraStopped(reason: beat.reason)) }
        return .live(beat)
    }
}

/// La alarma de un episodio de "Sin señal". Cada motivo nuevo (también dentro del mismo episodio)
/// vuelve a sonar aunque se hubiera silenciado el anterior. "Silenciar alarma" calla solo el actual.
public struct AlarmLatch: Sendable {
    private var loss: SignalWatch.Loss?
    public private(set) var silenced = false

    public init() {}

    /// La pérdida actual, o nil si hay señal. Devuelve si la alarma debe sonar.
    public mutating func update(_ loss: SignalWatch.Loss?) -> Bool {
        if loss != self.loss {
            self.loss = loss
            silenced = false
        }
        return loss != nil && !silenced
    }

    public mutating func silence() {
        silenced = true
    }
}
