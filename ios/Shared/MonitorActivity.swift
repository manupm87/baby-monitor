import ActivityKit
import AppIntents
import Foundation

/// Lo que comparten la app y su extensión (la Live Activity): el estado que se pinta y los botones.
/// Este archivo se compila en los dos.
struct MonitorActivityAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        enum Signal: String, Codable, Hashable {
            case searching, live, soundOnly, lost
        }

        var signal: Signal
        var night: Bool
        /// El nombre de lo que suena en la cámara, si suena algo.
        var lullaby: String?
        /// Sube con cada foto nueva de la cámara (0: aún ninguna). La foto está en `MonitorShared.snapshotURL`.
        var snapshot: Int
    }
}

enum MonitorShared {
    static let group = "group.com.dobratechlabs.babymonitor"

    /// La última foto pequeña de la cámara, en la carpeta compartida con la extensión.
    static var snapshotURL: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)?
            .appendingPathComponent("camera.jpg")
    }
}

/// Lo que hacen los botones de la Live Activity. iOS los ejecuta en la app (no en la extensión),
/// que rellena esto al empezar a mirar.
@MainActor
enum MonitorActions {
    static var toggleNight: (() -> Void)?
    static var toggleLullaby: (() -> Void)?
    static var nextLullaby: (() -> Void)?
}

struct ToggleNightIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Modo noche"

    func perform() async throws -> some IntentResult {
        await MainActor.run { MonitorActions.toggleNight?() }
        return .result()
    }
}

struct ToggleLullabyIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Poner o parar la nana"

    func perform() async throws -> some IntentResult {
        await MainActor.run { MonitorActions.toggleLullaby?() }
        return .result()
    }
}

struct NextLullabyIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Siguiente nana"

    func perform() async throws -> some IntentResult {
        await MainActor.run { MonitorActions.nextLullaby?() }
        return .result()
    }
}
