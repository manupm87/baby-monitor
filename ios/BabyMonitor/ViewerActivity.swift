import ActivityKit
import Foundation
import os
import UIKit

/// The viewer's Live Activity: the status, the camera's latest snapshot, and the Night and Lullaby
/// buttons on the Lock Screen and in the Dynamic Island. It starts when watching begins and ends when
/// it stops. If the app stops updating it (iOS has closed the app), it shows as stale after a minute.
@MainActor
final class ViewerActivity {
    typealias State = MonitorActivityAttributes.ContentState

    private static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "activity")
    private static let staleAfter: TimeInterval = 60
    /// Even if nothing changes, it's resent every so often so it doesn't show as stale.
    private static let refreshEvery: TimeInterval = 20

    private var activity: Activity<MonitorActivityAttributes>?
    private var state = State(signal: .searching, night: false, lullaby: nil, snapshot: 0, cameraBattery: nil)
    private var lastPush: Date?
    private var running = false
    /// Why the signal was lost, for the alert when it changes to lost.
    private var reason: String?

    func start() {
        running = true
        // Any left over from a previous run (the app closed without ending them) aren't needed.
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

    /// On every viewer tick (once a second). `cameraBattery`: the camera's battery level if it's low and
    /// not charging. `reason`: why the signal is lost, if it is. `soundAt`: when the last sound alert
    /// was, if it's recent.
    func update(signal: State.Signal, night: Bool, lullaby: String?, cameraBattery: Int?, reason: String? = nil,
                soundAt: Date? = nil) {
        self.reason = reason
        var next = state
        next.signal = signal
        next.night = night
        next.lullaby = lullaby
        next.cameraBattery = cameraBattery
        next.soundAt = soundAt
        push(next)
    }

    /// A new snapshot from the camera: into the shared folder, and the activity reads it again.
    func saveSnapshot(_ jpeg: Data) {
        guard activity != nil, let url = MonitorShared.snapshotURL else { return }
        do {
            try jpeg.write(to: url, options: .atomic)
        } catch {
            Self.log.error("Snapshot: \(error.localizedDescription, privacy: .public)")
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
            Self.log.info("Live Activity started")
        } catch {
            Self.log.error("Live Activity: \(error.localizedDescription, privacy: .public)")
        }
    }

    private func push(_ next: State) {
        // Dismissed by hand from the Lock Screen: it comes back the next time the app is opened.
        if let activity, activity.activityState == .dismissed || activity.activityState == .ended {
            self.activity = nil
        }
        if activity == nil {
            state = next
            return begin()
        }
        guard let activity else { return }
        if next == state, let lastPush, Date().timeIntervalSince(lastPush) < Self.refreshEvery { return }
        // Just lost: it lights up the screen and sounds (or a banner on phones without a Dynamic Island).
        // A new sound alert, with the app off screen (on screen, the banner says it): the same.
        let alert: AlertConfiguration? = if next.signal == .lost && state.signal != .lost {
            AlertConfiguration(title: "No signal", body: "\(reason ?? "")", sound: .default)
        } else if next.signal != .lost, let sound = next.soundAt, sound != state.soundAt,
                  UIApplication.shared.applicationState != .active {
            AlertConfiguration(title: "Sound in the baby’s room",
                               body: "It went on for a few seconds. Listen in to check on your baby.", sound: .default)
        } else {
            nil
        }
        state = next
        lastPush = Date()
        let content = ActivityContent(state: next, staleDate: Date().addingTimeInterval(Self.staleAfter))
        Task { await activity.update(content, alertConfiguration: alert) }
    }
}
