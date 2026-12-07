import SwiftUI
import UIKit

/// A problem to show on screen, in plain words, and whether "Open Settings" fixes it.
struct Problem: Equatable {
    let text: String
    var opensSettings = false
}

/// A problem notice: its text (never truncated) and, if it helps, an "Open Settings" button.
struct ProblemView: View {
    let problem: Problem
    var background = Palette.surface
    /// The text's color: dark on a light background (the amber warnings).
    var foreground = Palette.foreground
    /// Which Settings page "Open Settings" goes to: this app's, unless said otherwise.
    var settingsURL = UIApplication.openSettingsURLString

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(problem.text)
                .font(.subheadline)
                .foregroundStyle(foreground)
                .fixedSize(horizontal: false, vertical: true)
            if problem.opensSettings {
                Button("Open Settings") { AppSettings.open(settingsURL) }
                    .buttonStyle(.bordered)
                    .tint(foreground)
                    .frame(minHeight: 44)
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(background, in: RoundedRectangle(cornerRadius: 12))
    }
}

/// This app's page in the Settings app (camera, microphone, local network, Photos…).
@MainActor
enum AppSettings {
    static func open(_ address: String = UIApplication.openSettingsURLString) {
        guard let url = URL(string: address) else { return }
        UIApplication.shared.open(url)
    }
}

/// VoiceOver announcements, and how long passing notices stay on screen.
@MainActor
enum Announcer {
    static func say(_ text: String) {
        guard UIAccessibility.isVoiceOverRunning else { return }
        AccessibilityNotification.Announcement(text).post()
    }

    /// A notice stays longer while VoiceOver is running, so it can be read out and found.
    static func duration(_ seconds: Double) -> Duration {
        .seconds(UIAccessibility.isVoiceOverRunning ? max(seconds * 2.5, 8) : seconds)
    }
}

/// The dark backing behind text and buttons over the video. Opaque with Reduce Transparency or
/// Increase Contrast on.
struct VideoBacking<S: Shape>: ViewModifier {
    let shape: S
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @Environment(\.colorSchemeContrast) private var contrast

    func body(content: Content) -> some View {
        content.background(style, in: shape)
    }

    private var style: AnyShapeStyle {
        reduceTransparency || contrast == .increased ? AnyShapeStyle(Palette.surface) : AnyShapeStyle(.black.opacity(0.7))
    }
}

extension View {
    func videoBacking<S: Shape>(_ shape: S) -> some View {
        modifier(VideoBacking(shape: shape))
    }

    /// A hint only when there is one.
    @ViewBuilder func accessibilityHint(ifAny hint: String?) -> some View {
        if let hint { accessibilityHint(Text(hint)) } else { self }
    }
}

/// The app's mark: the Nana moon (the app icon). Decorative.
struct AppMark: View {
    var side: CGFloat = 88

    var body: some View {
        Group {
            // The app icon can't be loaded by name: AppMark is the same picture as a plain image asset
            // (Assets.xcassets/AppMark, exported from the 1024 icon).
            if let icon = UIImage(named: "AppMark") {
                Image(uiImage: icon).resizable()
            } else {
                Image(systemName: "moon.stars.fill").resizable().scaledToFit().padding(side * 0.2)
                    .foregroundStyle(Palette.accent)
                    .background(Palette.surface)
            }
        }
        .frame(width: side, height: side)
        .clipShape(RoundedRectangle(cornerRadius: side * 0.227, style: .continuous))
        .accessibilityHidden(true)
    }
}

struct Pill: View {
    let text: String
    let color: Color
    /// Shows a spinner instead of the dot (searching).
    var busy = false

    var body: some View {
        HStack(spacing: 6) {
            if busy {
                ProgressView()
                    .controlSize(.mini)
                    .tint(Palette.foreground)
            } else {
                Circle().fill(color).frame(width: 8, height: 8)
                    .accessibilityHidden(true)
            }
            Text(text)
                .font(.subheadline.weight(.medium))
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(Palette.foreground)
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .videoBacking(Capsule())
    }
}

/// The pills at the top: in a row, or one under another when they don't fit (large text sizes).
/// VoiceOver reads them as one element.
struct PillRow<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) { content }
            VStack(alignment: .leading, spacing: 6) { content }
        }
        .accessibilityElement(children: .combine)
    }
}

struct ActionButton: View {
    let title: String
    let symbol: String
    var active = false
    var accessibilityLabel: String?
    var accessibilityValue: String?
    let action: () -> Void

    @ScaledMetric(relativeTo: .footnote) private var minWidth: CGFloat = 88
    @ScaledMetric(relativeTo: .footnote) private var maxWidth: CGFloat = 120
    @ScaledMetric(relativeTo: .footnote) private var height: CGFloat = 70

    var body: some View {
        Button(action: action) {
            VStack(spacing: 6) {
                Image(systemName: symbol).font(.title2)
                    .accessibilityHidden(true)
                Text(title).font(.footnote.weight(.medium))
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .minimumScaleFactor(0.8)
            }
            .foregroundStyle(active ? Palette.onAccent : Palette.foreground)
            .padding(.horizontal, 6)
            .frame(minWidth: minWidth, maxWidth: maxWidth, minHeight: height)
            .background(active ? AnyShapeStyle(Palette.accent) : AnyShapeStyle(.clear), in: RoundedRectangle(cornerRadius: 16))
            .videoBacking(RoundedRectangle(cornerRadius: 16))
        }
        .accessibilityLabel(accessibilityLabel ?? title)
        .accessibilityValue(accessibilityValue ?? "")
        .accessibilityAddTraits(active ? .isSelected : [])
        .accessibilityShowsLargeContentViewer {
            Image(systemName: symbol)
            Text(title)
        }
    }
}

/// A small round button with its name underneath (the viewer's row).
struct RoundControl: View {
    let title: String
    let symbol: String
    var active = false
    var tint = Palette.accent
    /// What VoiceOver says, if not the title ("Stop recording"), and its value ("0:12").
    var label: String?
    var value: String?
    var hint: String?
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Face(title: title, symbol: symbol, active: active, tint: tint)
        }
        .accessibilityLabel(label ?? title)
        .accessibilityValue(value ?? "")
        .accessibilityHint(ifAny: hint)
        .accessibilityAddTraits(active ? .isSelected : [])
        .accessibilityShowsLargeContentViewer {
            Image(systemName: symbol)
            Text(title)
        }
    }

    struct Face: View {
        let title: String
        let symbol: String
        var active = false
        var tint = Palette.accent
        @Environment(\.isEnabled) private var enabled
        @ScaledMetric(relativeTo: .title3) private var side: CGFloat = 54

        var body: some View {
            VStack(spacing: 6) {
                Image(systemName: symbol)
                    .font(.title3)
                    .frame(width: side, height: side)
                    .foregroundStyle(active ? (tint == Palette.alert ? .white : Palette.onAccent) : Palette.foreground)
                    .background(active ? AnyShapeStyle(tint) : AnyShapeStyle(.clear), in: Circle())
                    .videoBacking(Circle())
                    .accessibilityHidden(true)
                Text(title)
                    .font(.caption.weight(.medium))
                    .monospacedDigit()
                    .foregroundStyle(Palette.foreground)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .frame(maxWidth: .infinity)
            .opacity(enabled ? 1 : 0.35)
        }
    }
}

/// Press and hold to talk, like a walkie-talkie. It responds on touch (haptic and color) without
/// waiting for the microphone to open, and vibrates again on release. With VoiceOver it's a button
/// that starts and stops talking.
struct TalkButton: View {
    let talking: Bool
    let onChange: (Bool) -> Void
    @State private var pressed = false
    @State private var press = UIImpactFeedbackGenerator(style: .medium)
    @State private var release = UIImpactFeedbackGenerator(style: .light)
    @Environment(\.isEnabled) private var enabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .title) private var side: CGFloat = 74

    private var lit: Bool { pressed || talking }

    var body: some View {
        VStack(spacing: 6) {
            ZStack {
                // While talking, a pulsing ring (a still one with Reduce Motion). It leaves the view
                // tree on release, so the animation (which repeats forever) goes with it.
                if talking {
                    if reduceMotion {
                        Circle()
                            .stroke(Palette.accent, lineWidth: 3)
                            .frame(width: side + 12, height: side + 12)
                    } else {
                        Circle()
                            .stroke(Palette.accent, lineWidth: 3)
                            .frame(width: side, height: side)
                            .phaseAnimator([false, true]) { ring, grown in
                                ring.scaleEffect(grown ? 1.35 : 1).opacity(grown ? 0 : 0.9)
                            } animation: { grown in
                                grown ? .easeOut(duration: 0.9) : nil
                            }
                    }
                }
                Image(systemName: lit ? "mic.fill" : "mic")
                    .font(.title)
                    .frame(width: side, height: side)
                    .foregroundStyle(lit ? Palette.onAccent : Palette.foreground)
                    .background(lit ? AnyShapeStyle(Palette.accent) : AnyShapeStyle(.clear), in: Circle())
                    .videoBacking(Circle())
                    .scaleEffect(pressed && !reduceMotion ? 1.12 : 1)
                    .animation(.spring(response: 0.2, dampingFraction: 0.6), value: pressed)
            }
            Text(lit ? "Talking" : "Talk")
                .font(.caption.weight(.medium))
                .foregroundStyle(Palette.foreground)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity)
        .opacity(enabled ? 1 : 0.35)
        .contentShape(Rectangle())
        .gesture(
            DragGesture(minimumDistance: 0)
                .onChanged { _ in
                    guard enabled, !pressed else { return }
                    pressed = true
                    press.impactOccurred(intensity: 1)
                    release.prepare()
                    onChange(true)
                }
                .onEnded { _ in
                    guard pressed else { return }
                    pressed = false
                    release.impactOccurred(intensity: 1)
                    press.prepare()
                    onChange(false)
                }
        )
        .onAppear { press.prepare() }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Talk")
        .accessibilityValue(talking ? "Talking" : "Not talking")
        .accessibilityHint("Starts or stops talking to your baby")
        .accessibilityAddTraits(.isButton)
        .accessibilityAction {
            guard enabled else { return }
            onChange(!talking)
        }
        .accessibilityShowsLargeContentViewer {
            Image(systemName: "mic")
            Text("Talk")
        }
    }
}
