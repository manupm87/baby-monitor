import ActivityKit
import Foundation
import os
import UIKit

/// La Live Activity del espectador: el estado, la última foto de la cámara y los botones de Noche y
/// Nana en la pantalla de bloqueo y la Dynamic Island. Empieza al mirar y termina al dejar de mirar.
/// Si la app deja de actualizarla (iOS la ha cerrado), al minuto se ve como caducada.
@MainActor
final class ViewerActivity {
    typealias State = MonitorActivityAttributes.ContentState

    private static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "actividad")
    private static let staleAfter: TimeInterval = 60
    /// Aunque nada cambie, se vuelve a mandar cada tanto para que no se vea caducada.
    private static let refreshEvery: TimeInterval = 20

    private var activity: Activity<MonitorActivityAttributes>?
    private var state = State(signal: .searching, night: false, lullaby: nil, snapshot: 0)
    private var lastPush: Date?
    private var running = false

    func start() {
        running = true
        // Las que quedaran de otra vez (la app cerrada sin terminarlas) sobran.
        for old in Activity<MonitorActivityAttributes>.activities {
            Task { await old.end(nil, dismissalPolicy: .immediate) }
        }
        begin()
    }

    func stop() {
        running = false
        let activity = activity
        self.activity = nil
        Task { await activity?.end(nil, dismissalPolicy: .immediate) }
    }

    /// En cada segundo del espectador.
    func update(signal: State.Signal, night: Bool, lullaby: String?) {
        var next = state
        next.signal = signal
        next.night = night
        next.lullaby = lullaby
        push(next)
    }

    /// Una foto nueva de la cámara: a la carpeta compartida, y la actividad la vuelve a leer.
    func saveSnapshot(_ jpeg: Data) {
        guard activity != nil, let url = MonitorShared.snapshotURL else { return }
        do {
            try jpeg.write(to: url, options: .atomic)
        } catch {
            Self.log.error("Foto: \(error.localizedDescription, privacy: .public)")
            return
        }
        var next = state
        next.snapshot += 1
        push(next)
    }

    private func begin() {
        guard running, activity == nil, ActivityAuthorizationInfo().areActivitiesEnabled,
              UIApplication.shared.applicationState == .active
        else { return }
        do {
            activity = try Activity.request(
                attributes: MonitorActivityAttributes(),
                content: ActivityContent(state: state, staleDate: Date().addingTimeInterval(Self.staleAfter))
            )
            lastPush = Date()
            Self.log.info("Live Activity abierta")
        } catch {
            Self.log.error("Live Activity: \(error.localizedDescription, privacy: .public)")
        }
    }

    private func push(_ next: State) {
        // Quitada a mano desde la pantalla de bloqueo: vuelve la próxima vez que se abra la app.
        if let activity, activity.activityState == .dismissed || activity.activityState == .ended {
            self.activity = nil
        }
        if activity == nil {
            state = next
            return begin()
        }
        guard let activity else { return }
        if next == state, let lastPush, Date().timeIntervalSince(lastPush) < Self.refreshEvery { return }
        state = next
        lastPush = Date()
        let content = ActivityContent(state: next, staleDate: Date().addingTimeInterval(Self.staleAfter))
        Task { await activity.update(content) }
    }
}
