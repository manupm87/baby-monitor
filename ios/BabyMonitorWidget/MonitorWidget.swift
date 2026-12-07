import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

/// The app's extension: only the viewer's Live Activity (Lock Screen and Dynamic Island).
@main
struct MonitorWidgets: WidgetBundle {
    var body: some Widget {
        MonitorLiveActivity()
    }
}

private enum Colors {
    static let foreground = Color(red: 0xf6 / 255, green: 0xee / 255, blue: 0xe2 / 255)
    static let accent = Color(red: 0xf4 / 255, green: 0xb5 / 255, blue: 0x6a / 255)
    static let ok = Color(red: 0x9a / 255, green: 0xd7 / 255, blue: 0xae / 255)
    static let alert = Color(red: 0xd9 / 255, green: 0x3a / 255, blue: 0x40 / 255)
    static let muted = Color(red: 0xa9 / 255, green: 0xa0 / 255, blue: 0xb3 / 255)
    static let onAccent = Color(red: 0x2b / 255, green: 0x1a / 255, blue: 0x04 / 255)
}

struct MonitorLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: MonitorActivityAttributes.self) { context in
            LockScreenView(state: context.state, stale: context.isStale)
                .activityBackgroundTint(context.state.signal == .lost && !context.isStale
                    ? Colors.alert.opacity(0.85) : Color.black.opacity(0.75))
                .activitySystemActionForegroundColor(Colors.foreground)
        } dynamicIsland: { context in
            let state = context.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Snapshot(version: state.snapshot)
                        .frame(width: 96, height: 72)
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Controls(state: state)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    StatusLine(state: state, stale: context.isStale)
                }
            } compactLeading: {
                // The camera's battery running low takes the place of the mode: it needs the parent.
                if state.cameraBattery != nil, !context.isStale {
                    Image(systemName: "battery.25")
                        .foregroundStyle(Colors.accent)
                        .accessibilityLabel(Text(lowBatteryText(state)))
                } else {
                    Image(systemName: state.night ? "moon.fill" : "video.fill")
                        .foregroundStyle(signalColor(state.signal, stale: context.isStale))
                }
            } compactTrailing: {
                Text(shortText(state, stale: context.isStale))
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(signalColor(state.signal, stale: context.isStale))
            } minimal: {
                // A symbol, not just a color: "lost" reads without telling red from green.
                Image(systemName: minimalSymbol(state.signal, stale: context.isStale))
                    .foregroundStyle(signalColor(state.signal, stale: context.isStale))
                    .accessibilityLabel(Text(longText(state, stale: context.isStale)))
            }
            .keylineTint(signalColor(state.signal, stale: context.isStale))
        }
    }
}

private struct LockScreenView: View {
    let state: MonitorActivityAttributes.ContentState
    let stale: Bool

    var body: some View {
        HStack(spacing: 10) {
            Snapshot(version: state.snapshot)
                .frame(width: 100, height: 75)
                .clipShape(RoundedRectangle(cornerRadius: 12))
            StatusLine(state: state, stale: stale)
            Spacer(minLength: 0)
            Controls(state: state)
        }
        .padding(14)
        .foregroundStyle(Colors.foreground)
    }
}

/// The camera's latest snapshot (or an icon if there's none yet).
private struct Snapshot: View {
    let version: Int

    var body: some View {
        if version > 0, let url = MonitorShared.snapshotURL,
           let image = UIImage(contentsOfFile: url.path) {
            Image(uiImage: image)
                .resizable()
                .scaledToFill()
                .id(version)
                .accessibilityLabel(Text("Latest picture", comment: "The camera's latest snapshot in the Live Activity"))
        } else {
            ZStack {
                Color.white.opacity(0.1)
                Image(systemName: "video.fill").foregroundStyle(Colors.muted)
            }
            .accessibilityHidden(true)
        }
    }
}

private struct StatusLine: View {
    let state: MonitorActivityAttributes.ContentState
    let stale: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 6) {
                Circle().fill(signalColor(state.signal, stale: stale)).frame(width: 8, height: 8)
                Text(longText(state, stale: stale)).font(.subheadline.weight(.semibold))
            }
            if !stale, state.cameraBattery != nil {
                Label(lowBatteryText(state), systemImage: "battery.25")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Colors.accent)
            }
            if !stale, state.signal != .lost, let ago = soundAgo(state) {
                Label(ago, systemImage: "waveform")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Colors.accent)
            }
            if let lullaby = state.lullaby {
                Label(lullaby, systemImage: "music.note")
                    .font(.caption)
                    .foregroundStyle(Colors.foreground.opacity(0.85))
            } else if state.night {
                Label("Night mode", systemImage: "moon.fill")
                    .font(.caption)
                    .foregroundStyle(Colors.foreground.opacity(0.85))
            }
        }
        .foregroundStyle(Colors.foreground)
    }
}

/// Night and Lullaby (with "next" while one is playing). They run in the app, without opening it.
private struct Controls: View {
    let state: MonitorActivityAttributes.ContentState

    var body: some View {
        HStack(spacing: 6) {
            Button(intent: ToggleNightIntent()) {
                Image(systemName: state.night ? "moon.fill" : "moon")
            }
            .buttonStyle(RoundStyle(active: state.night))
            .accessibilityLabel(Text("Night mode"))
            .accessibilityAddTraits(state.night ? .isSelected : [])
            Button(intent: ToggleLullabyIntent()) {
                Image(systemName: state.lullaby == nil ? "music.note" : "stop.fill")
            }
            .buttonStyle(RoundStyle(active: state.lullaby != nil))
            .accessibilityLabel(state.lullaby == nil ? Text("Play lullaby") : Text("Stop lullaby"))
            if state.lullaby != nil {
                Button(intent: NextLullabyIntent()) {
                    Image(systemName: "forward.fill")
                }
                .buttonStyle(RoundStyle(active: false))
                .accessibilityLabel(Text("Next lullaby"))
            }
        }
    }
}

private struct RoundStyle: ButtonStyle {
    let active: Bool

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .frame(width: 44, height: 44)  // the minimum touch target
            .foregroundStyle(active ? Colors.onAccent : Colors.foreground)
            .background(active ? Colors.accent : Color.white.opacity(0.15), in: Circle())
            .opacity(configuration.isPressed ? 0.6 : 1)
    }
}

/// "Camera battery 15%", for the low-battery indicator.
private func lowBatteryText(_ state: MonitorActivityAttributes.ContentState) -> String {
    let level = (Double(state.cameraBattery ?? 0) / 100).formatted(.percent)
    return String(localized: "Camera battery \(level)", comment: "The camera's battery is low and it isn't charging")
}

/// "Sound detected · 2 min ago" while the last sound alert is recent. The app updates the activity
/// at least every 20 s, which redraws it.
private func soundAgo(_ state: MonitorActivityAttributes.ContentState) -> String? {
    guard let soundAt = state.soundAt else { return nil }
    let elapsed = Date().timeIntervalSince(soundAt)
    guard elapsed < MonitorActivityAttributes.ContentState.soundShownFor else { return nil }
    let minutes = max(0, Int(elapsed / 60))
    return minutes == 0
        ? String(localized: "Sound detected · just now", comment: "Live Activity: a sound alert was less than a minute ago")
        : String(localized: "Sound detected · \(minutes) min ago", comment: "Live Activity: when the last sound alert was")
}

private func signalColor(_ signal: MonitorActivityAttributes.ContentState.Signal, stale: Bool) -> Color {
    if stale { return Colors.muted }
    switch signal {
    case .live: return Colors.ok
    case .soundOnly: return Colors.accent
    case .lost: return Colors.alert
    case .searching: return Colors.muted
    }
}

private func minimalSymbol(_ signal: MonitorActivityAttributes.ContentState.Signal, stale: Bool) -> String {
    if stale { return "video.slash.fill" }
    switch signal {
    case .lost: return "exclamationmark.triangle.fill"
    case .soundOnly: return "waveform"
    case .live, .searching: return "video.fill"
    }
}

private func longText(_ state: MonitorActivityAttributes.ContentState, stale: Bool) -> String {
    if stale { return String(localized: "No updates from the viewer") }
    switch state.signal {
    case .live: return String(localized: "Live")
    case .soundOnly: return String(localized: "Sound only")
    case .lost: return String(localized: "No signal")
    case .searching: return String(localized: "Looking for the camera…")
    }
}

private func shortText(_ state: MonitorActivityAttributes.ContentState, stale: Bool) -> String {
    if stale { return "—" }
    switch state.signal {
    case .live: return String(localized: "live.compact", defaultValue: "Live", comment: "Compact Dynamic Island label")
    case .soundOnly: return String(localized: "Sound", comment: "Compact Dynamic Island label: sound only")
    case .lost: return String(localized: "No signal")
    case .searching: return String(localized: "Searching", comment: "Compact Dynamic Island label")
    }
}
