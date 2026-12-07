import Foundation

/// What happened during the night on the viewer, newest first: sounds, signal losses and camera
/// warnings. Only the last 100 events of the last 24 hours are kept.
public struct NightLog: Codable, Equatable, Sendable {
    public static let limit = 100
    public static let maxAge: TimeInterval = 24 * 60 * 60

    public struct Entry: Codable, Equatable, Identifiable, Sendable {
        public enum Kind: Codable, Equatable, Sendable {
            /// A sound alert: its loudest moment (dBFS) and how far above the room's background.
            case sound(peak: Float, aboveFloor: Float)
            /// The signal was lost, and why (in the viewer's language at the time).
            case signalLost(reason: String)
            case signalRestored
            /// The camera's battery ran low (its level, if known).
            case cameraBatteryLow(level: Int?)
            case cameraTooHot
        }

        public let id: UUID
        public let date: Date
        public let kind: Kind

        public init(id: UUID = UUID(), date: Date, kind: Kind) {
            self.id = id
            self.date = date
            self.kind = kind
        }
    }

    public private(set) var entries: [Entry] = []

    public init() {}

    public mutating func add(_ kind: Entry.Kind, at date: Date) {
        entries.insert(Entry(date: date, kind: kind), at: 0)
        prune(now: date)
    }

    /// Drops what's more than 24 hours old, and anything beyond the last 100.
    public mutating func prune(now: Date) {
        entries.removeAll { now.timeIntervalSince($0.date) > Self.maxAge }
        if entries.count > Self.limit { entries.removeLast(entries.count - Self.limit) }
    }

    public mutating func clear() {
        entries = []
    }
}
