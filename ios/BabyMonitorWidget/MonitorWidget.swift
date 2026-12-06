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
                Image(systemName: state.night ? "moon.fill" : "video.fill")
                    .foregroundStyle(signalColor(state.signal, stale: context.isStale))
            } compactTrailing: {
                Text(shortText(state, stale: context.isStale))
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(signalColor(state.signal, stale: context.isStale))
            } minimal: {
                Circle()
                    .fill(signalColor(state.signal, stale: context.isStale))
                    .frame(width: 10, height: 10)
            }
            .keylineTint(signalColor(state.signal, stale: context.isStale))
        }
    }
}

private struct LockScreenView: View {
    let state: MonitorActivityAttributes.ContentState
    let stale: Bool

    var body: some View {
        HStack(spacing: 12) {
            Snapshot(version: state.snapshot)
                .frame(width: 112, height: 84)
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
        } else {
            ZStack {
                Color.white.opacity(0.1)
                Image(systemName: "video.fill").foregroundStyle(Colors.muted)
            }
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
        HStack(spacing: 8) {
            Button(intent: ToggleNightIntent()) {
                Image(systemName: state.night ? "moon.fill" : "moon")
            }
            .buttonStyle(RoundStyle(active: state.night))
            Button(intent: ToggleLullabyIntent()) {
                Image(systemName: state.lullaby == nil ? "music.note" : "stop.fill")
            }
            .buttonStyle(RoundStyle(active: state.lullaby != nil))
            if state.lullaby != nil {
                Button(intent: NextLullabyIntent()) {
                    Image(systemName: "forward.fill")
                }
                .buttonStyle(RoundStyle(active: false))
            }
        }
    }
}

private struct RoundStyle: ButtonStyle {
    let active: Bool

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .frame(width: 40, height: 40)
            .foregroundStyle(active ? Colors.onAccent : Colors.foreground)
            .background(active ? Colors.accent : Color.white.opacity(0.15), in: Circle())
            .opacity(configuration.isPressed ? 0.6 : 1)
    }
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
