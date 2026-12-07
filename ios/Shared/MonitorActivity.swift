import ActivityKit
import AppIntents
import Foundation

/// What the app and its extension (the Live Activity) share: the state that gets drawn and the buttons.
/// This file is compiled into both.
struct MonitorActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        enum Signal: String, Codable, Hashable {
            case searching, live, soundOnly, lost
        }

        var signal: Signal
        var night: Bool
        /// The name of what's playing on the camera, if anything.
        var lullaby: String?
        /// Goes up with each new snapshot from the camera (0: none yet). The image is at `MonitorShared.snapshotURL`.
        var snapshot: Int
        /// The camera's battery level (0–100) while it's low and not charging; nil otherwise.
        var cameraBattery: Int?
        /// When the last sound alert was, while it's recent (`soundShownFor`); nil otherwise.
        var soundAt: Date?

        /// How long "Sound detected · 2 min ago" stays on the Live Activity.
        static let soundShownFor: TimeInterval = 15 * 60
    }
}

enum MonitorShared {
    static let group = "group.com.dobratechlabs.babymonitor"

    /// The camera's latest small snapshot, in the folder shared with the extension.
    static var snapshotURL: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?
            .appendingPathComponent("camera.jpg")
    }
}

/// What the Live Activity buttons do. iOS runs them in the app (not in the extension), which fills
/// these in when it starts watching.
@MainActor
enum MonitorActions {
    static var toggleNight: (() -> Void)?
    static var toggleLullaby: (() -> Void)?
    static var nextLullaby: (() -> Void)?
}

struct ToggleNightIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Night Mode"

    func perform() async throws -> some IntentResult {
        await MainActor.run { MonitorActions.toggleNight?() }
        return .result()
    }
}

struct ToggleLullabyIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Play or Stop Lullaby"

    func perform() async throws -> some IntentResult {
        await MainActor.run { MonitorActions.toggleLullaby?() }
        return .result()
    }
}

struct NextLullabyIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Next Lullaby"

    func perform() async throws -> some IntentResult {
        await MainActor.run { MonitorActions.nextLullaby?() }
        return .result()
    }
}
