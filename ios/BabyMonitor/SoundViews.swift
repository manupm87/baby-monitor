import BabyMonitorKit
import SwiftUI

extension SoundSensitivity {
    /// Its name in the ••• › Sound Alerts menu.
    var title: String {
        switch self {
        case .off: String(localized: "sound-alerts.off", defaultValue: "Off", comment: "Sound alerts setting: no alerts")
        case .loud: String(localized: "Loud Sounds Only", comment: "Sound alerts setting")
        case .normal: String(localized: "Normal", comment: "Sound alerts setting")
        case .sensitive: String(localized: "Sensitive", comment: "Sound alerts setting: even quiet sounds")
        }
    }
}

extension SoundLevel {
    /// In words, for VoiceOver and the night log.
    var title: String {
        switch self {
        case .quiet: String(localized: "Quiet", comment: "Sound level")
        case .some: String(localized: "Some sound", comment: "Sound level")
        case .loud: String(localized: "Loud", comment: "Sound level")
        }
    }
}

/// How loud the baby's room is right now: four small bars next to the status. It reads the level
/// five times a second (once with Reduce Motion, without animating), only while on screen.
struct SoundMeter: View {
    let controller: ViewerController
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .footnote) private var barWidth: CGFloat = 3
    @ScaledMetric(relativeTo: .footnote) private var height: CGFloat = 14

    var body: some View {
        TimelineView(.periodic(from: .now, by: reduceMotion ? 1 : 0.2)) { _ in
            let reading = controller.talking ? nil : controller.soundLevel()
            let lit = reading?.bars ?? 0
            HStack(alignment: .bottom, spacing: 2) {
                ForEach(1...4, id: \.self) { bar in
                    Capsule()
                        .fill(bar <= lit ? color(reading?.level) : Palette.foreground.opacity(0.25))
                        .frame(width: barWidth, height: height * CGFloat(bar + 1) / 5)
                }
            }
            .frame(height: height, alignment: .bottom)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.15), value: lit)
            .padding(.horizontal, 8)
            .padding(.vertical, 6)
            .videoBacking(RoundedRectangle(cornerRadius: 8))
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("Sound level"))
            .accessibilityValue(Text(value(reading?.level)))
        }
    }

    private func color(_ level: SoundLevel?) -> Color {
        level == .loud ? Palette.accent : Palette.foreground
    }

    private func value(_ level: SoundLevel?) -> String {
        if controller.talking { return String(localized: "Paused while you talk", comment: "Sound level: the viewer is talking") }
        return (level ?? .quiet).title
    }
}

/// "Sound in the baby's room", for a few seconds after a sound alert.
struct SoundBanner: View {
    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "waveform")
                .accessibilityHidden(true)
            Text(SignalNotifier.soundTitle)
                .font(.subheadline.weight(.semibold))
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(Palette.onAccent)
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.accent, in: RoundedRectangle(cornerRadius: 12))
        .accessibilityElement(children: .combine)
    }
}

/// Tonight's events, newest first, grouped by the hour.
struct NightLogView: View {
    let controller: ViewerController
    @Environment(\.dismiss) private var dismiss
    @State private var confirmingClear = false

    private var entries: [NightLog.Entry] { controller.nightLog.entries }

    var body: some View {
        NavigationStack {
            Group {
                if entries.isEmpty {
                    ContentUnavailableView {
                        Label("Nothing yet tonight", systemImage: "moon.stars")
                    } description: {
                        Text("Sounds, signal losses and camera warnings will show up here.")
                    }
                } else {
                    List {
                        ForEach(hours, id: \.start) { hour in
                            Section {
                                ForEach(hour.entries) { NightLogRow(entry: $0) }
                            } header: {
                                Text(hour.start, format: .dateTime.weekday(.abbreviated).hour().minute())
                            }
                        }
                    }
                }
            }
            .navigationTitle("Night Log")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Clear", role: .destructive) { confirmingClear = true }
                        .disabled(entries.isEmpty)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .confirmationDialog("Clear the night log?", isPresented: $confirmingClear, titleVisibility: .visible) {
                Button("Clear Log", role: .destructive) { controller.clearLog() }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("All the events in the log are deleted. This can’t be undone.")
            }
        }
    }

    /// The entries by the hour they happened in, newest first.
    private var hours: [(start: Date, entries: [NightLog.Entry])] {
        var groups: [(start: Date, entries: [NightLog.Entry])] = []
        for entry in entries {
            let start = Calendar.current.dateInterval(of: .hour, for: entry.date)?.start ?? entry.date
            if groups.last?.start == start {
                groups[groups.count - 1].entries.append(entry)
            } else {
                groups.append((start, [entry]))
            }
        }
        return groups
    }
}

private struct NightLogRow: View {
    let entry: NightLog.Entry

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Image(systemName: symbol)
                .foregroundStyle(color)
                .frame(minWidth: 24)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline) {
                    Text(title)
                        .font(.body.weight(.medium))
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 8)
                    Text(entry.date, format: .dateTime.hour().minute())
                        .font(.subheadline)
                        .monospacedDigit()
                        .foregroundStyle(.secondary)
                }
                if let detail {
                    Text(detail)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .padding(.vertical, 2)
        .accessibilityElement(children: .combine)
    }

    private var symbol: String {
        switch entry.kind {
        case .sound: "waveform"
        case .signalLost: "exclamationmark.triangle.fill"
        case .signalRestored: "checkmark.circle.fill"
        case .cameraBatteryLow: "battery.25"
        case .cameraTooHot: "thermometer.high"
        }
    }

    private var color: Color {
        switch entry.kind {
        case .sound, .cameraBatteryLow, .cameraTooHot: Palette.accent
        case .signalLost: Palette.alert
        case .signalRestored: Palette.ok
        }
    }

    private var title: String {
        switch entry.kind {
        case .sound: SignalNotifier.soundTitle
        case .signalLost: String(localized: "No signal")
        case .signalRestored: String(localized: "Signal back", comment: "Night log: the signal was restored")
        case .cameraBatteryLow: String(localized: "Camera battery low")
        case .cameraTooHot: String(localized: "Camera too hot")
        }
    }

    private var detail: String? {
        switch entry.kind {
        case let .sound(peak, aboveFloor):
            let level = SoundLevel.of(peak, floor: peak - aboveFloor).title
            let decibels = Int(aboveFloor.rounded())
            return String(localized: "\(level) · \(decibels) dB above the room’s background",
                          comment: "Night log: how loud a sound alert was, e.g. “Loud · 24 dB above the room’s background”")
        case let .signalLost(reason): return reason
        case let .cameraBatteryLow(level): return level.map(ViewerController.percent)
        case .signalRestored, .cameraTooHot: return nil
        }
    }
}
