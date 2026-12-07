import Foundation

/// How readily a sound in the baby's room becomes an alert on the viewer.
public enum SoundSensitivity: String, CaseIterable, Identifiable, Sendable {
    case off, loud, normal, sensitive

    public var id: String { rawValue }

    /// What new viewers start with: parents expect a monitor to tell them when the baby cries.
    public static let standard = SoundSensitivity.normal

    /// How far above the room's background (dB) a sound has to be.
    ///
    /// The levels are RMS dBFS of the camera's sound as it arrives (after the camera's WebRTC noise
    /// suppression and gain control), measured in 100 ms windows:
    /// - A quiet nursery sits around −70…−60 dBFS; a fan or white noise machine, −50…−35.
    /// - Fussing or talking a couple of meters from the camera, around −45…−35; crying, −30…−15.
    /// So 8 dB over the background picks up whimpers, 12 dB fussing and crying, and 18 dB only
    /// proper crying or something loud (a door slam lasting long enough, a dog barking).
    public var margin: Float {
        switch self {
        case .sensitive: 8
        case .normal: 12
        case .off, .loud: 18
        }
    }

    /// The level a sound has to reach whatever the background, so that in a nearly silent room
    /// (−80 dBFS) a sound far too faint to matter doesn't count as "above the background".
    public var minimum: Float {
        switch self {
        case .sensitive: -55
        case .normal: -45
        case .off, .loud: -35
        }
    }
}

/// How loud the camera's sound is right now, relative to the room's background: for the meter.
public enum SoundLevel: Int, Comparable, Sendable {
    case quiet, some, loud

    /// Below this a sound is always quiet, whatever the background.
    public static let silence: Float = -65

    /// How many of the meter's four bars light up (1…4).
    public static func bars(_ level: Float, floor: Float?) -> Int {
        let excess = level - max(floor ?? silence, silence)
        return switch excess {
        case ..<4: 1
        case ..<12: 2
        case ..<20: 3
        default: 4
        }
    }

    public static func of(_ level: Float, floor: Float?) -> SoundLevel {
        switch bars(level, floor: floor) {
        case 1: .quiet
        case 2: .some
        default: .loud
        }
    }

    public static func < (a: SoundLevel, b: SoundLevel) -> Bool { a.rawValue < b.rawValue }
}

/// Decides when the camera's sound is "the baby is crying / making noise", from its level every
/// 100 ms (RMS dBFS).
///
/// - The room's background (`floor`) is the 10th percentile of the last 60 s of levels: a fan or
///   white noise becomes the background within a minute and doesn't set it off, while the gaps
///   between cries keep it low during crying.
/// - A sound counts when it's `margin` over the background and at least `minimum`, for 1.5 s within
///   3 s: a cough, a click or a door doesn't last that long.
/// - After an alert, none for 60 s; none in the first 10 s after (re)connecting, while the
///   background settles; and none while a lullaby or white noise plays on the camera, since its
///   microphone hears it (`suppressed`).
public struct SoundDetector: Sendable {
    /// Each level covers this long.
    public static let window: TimeInterval = 0.1
    public static let cooldown: TimeInterval = 60
    public static let warmup: TimeInterval = 10
    /// Loud windows needed (1.5 s)…
    static let sustain = 15
    /// …among the last ones (3 s).
    static let span = 30
    /// The background is worked out over this many windows (60 s)…
    static let floorSpan = 600
    /// …once there are at least this many (2 s).
    static let floorMinimum = 20
    static let floorPercentile = 0.1
    /// Anything above this, sustained, is loud whatever the background (a very noisy room).
    static let ceiling: Float = -10
    /// Levels are kept in 1 dB steps from 0 down to −120 dBFS.
    private static let bins = 121

    public struct Alert: Equatable, Sendable {
        /// The loudest window of the sound, in dBFS.
        public let peak: Float
        /// How far above the room's background that was, in dB.
        public let aboveFloor: Float
    }

    public var sensitivity: SoundSensitivity
    /// The room's background level (dBFS), once there's enough to tell.
    public private(set) var floor: Float?

    private var histogram: [Int]
    private var history: [UInt8]
    private var historyNext = 0
    private var historyCount = 0
    private var recent: [Bool]
    private var recentNext = 0
    private var loudCount = 0
    private var peak: Float = -.infinity
    private var startedAt: TimeInterval?
    private var lastAlert: TimeInterval?

    public init(sensitivity: SoundSensitivity = .standard) {
        self.sensitivity = sensitivity
        histogram = Array(repeating: 0, count: Self.bins)
        history = Array(repeating: 0, count: Self.floorSpan)
        recent = Array(repeating: false, count: Self.span)
    }

    /// The signal came (back): no alerts for the next 10 s. What was learned of the background stays.
    public mutating func restart(at time: TimeInterval) {
        startedAt = time
        clearRecent()
    }

    /// The level that sets it off right now, if the background is known.
    public var threshold: Float? {
        floor.map { min(max($0 + sensitivity.margin, sensitivity.minimum), Self.ceiling) }
    }

    /// One 100 ms window. `level`: its RMS in dBFS, or nil if it doesn't count (the viewer was
    /// talking, so it's their own echo). `suppressed`: a lullaby is playing on the camera.
    /// Returns an alert when one fires.
    public mutating func feed(_ level: Float?, at time: TimeInterval, suppressed: Bool = false) -> Alert? {
        if startedAt == nil { startedAt = time }
        guard let raw = level, !raw.isNaN else {
            clearRecent()
            return nil
        }
        let level = min(max(raw, -Float(Self.bins - 1)), 0)
        // A lullaby isn't the room's background either: it would leave the floor too high when it stops.
        guard !suppressed else {
            clearRecent()
            return nil
        }
        remember(level)
        guard let threshold else { return nil }

        let loud = level >= threshold
        if recent[recentNext] { loudCount -= 1 }
        recent[recentNext] = loud
        recentNext = (recentNext + 1) % Self.span
        if loud {
            loudCount += 1
            peak = max(peak, level)
        } else if loudCount == 0 {
            peak = -.infinity
        }

        guard sensitivity != .off, loudCount >= Self.sustain,
              let startedAt, time - startedAt >= Self.warmup,
              lastAlert.map({ time - $0 >= Self.cooldown }) ?? true,
              let floor
        else { return nil }
        lastAlert = time
        let alert = Alert(peak: peak, aboveFloor: peak - floor)
        clearRecent()
        return alert
    }

    private mutating func clearRecent() {
        for i in recent.indices { recent[i] = false }
        loudCount = 0
        peak = -.infinity
    }

    private mutating func remember(_ level: Float) {
        let bin = UInt8(min(max(Int((-level).rounded()), 0), Self.bins - 1))
        if historyCount == Self.floorSpan {
            histogram[Int(history[historyNext])] -= 1
        } else {
            historyCount += 1
        }
        history[historyNext] = bin
        histogram[Int(bin)] += 1
        historyNext = (historyNext + 1) % Self.floorSpan
        guard historyCount >= Self.floorMinimum else { return }
        // The percentile from the quiet end: bins go from loud (0 dB) to quiet (−120 dB).
        var wanted = Int(Double(historyCount) * Self.floorPercentile)
        for bin in stride(from: Self.bins - 1, through: 0, by: -1) {
            wanted -= histogram[bin]
            if wanted < 0 {
                floor = -Float(bin)
                return
            }
        }
    }
}
