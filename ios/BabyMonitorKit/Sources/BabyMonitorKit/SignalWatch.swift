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

    public func status(at now: Date) -> Status {
        guard let beat = lastBeat, let at = lastBeatAt else {
            return everConnected ? .lost(.disconnected) : .searching
        }
        if now.timeIntervalSince(at) > Self.beatTimeout { return .lost(.noBeat) }
        if !beat.streaming { return .lost(.cameraStopped(reason: beat.reason)) }
        return .live(beat)
    }
}
