import Foundation

/// What the viewer knows about the camera's signal, based on the heartbeats.
/// A dropout must never look like "the baby is asleep": once the camera has been seen, any
/// silence longer than 8 s is a loss, not a search.
public struct SignalWatch: Sendable {
    public static let beatTimeout: TimeInterval = 8

    public enum Loss: Equatable, Sendable {
        case noBeat
        /// The camera says it isn't streaming: why, as the heartbeat's `cause` code and `reason` text.
        case cameraStopped(cause: String?, reason: String?)
        case disconnected
        /// This device's audio has been cut for 5 s (a call, Siri, another app).
        case audioStopped

        /// Two stops are the same loss if they have the same cause; only when neither camera sends a
        /// cause (an older version) does the reason text decide. So the alarm, which sounds again for
        /// each new loss, doesn't go off again just because the text changed (a camera switching
        /// language) while the cause stays the same.
        public static func == (a: Loss, b: Loss) -> Bool {
            switch (a, b) {
            case (.noBeat, .noBeat), (.disconnected, .disconnected), (.audioStopped, .audioStopped):
                true
            case let (.cameraStopped(causeA, reasonA), .cameraStopped(causeB, reasonB)):
                causeA != nil || causeB != nil ? causeA == causeB : reasonA == reasonB
            default:
                false
            }
        }
    }

    public enum Status: Equatable, Sendable {
        /// Hasn't seen the camera yet in this session.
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

    /// The control channel has closed.
    public mutating func disconnected() {
        lastBeat = nil
        lastBeatAt = nil
    }

    /// How long this device's audio can be cut before the signal counts as lost.
    public static let audioTimeout: TimeInterval = 5

    /// - Parameter audioStoppedSince: since when this device's audio has been cut, if it is.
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
        if !beat.streaming { return .lost(.cameraStopped(cause: beat.cause, reason: beat.reason)) }
        return .live(beat)
    }
}

/// The alarm for a "No signal" episode. Each new reason (even within the same episode) sounds again
/// even if the previous one was silenced. "Silence alarm" only silences the current one.
public struct AlarmLatch: Sendable {
    private var loss: SignalWatch.Loss?
    public private(set) var silenced = false

    public init() {}

    /// The current loss, or nil if there is signal. Returns whether the alarm should sound.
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
