import BabyMonitorKit
import SwiftUI

/// Choose what plays on the camera by swiping, like the modes in the Camera app: the option in the
/// middle is the chosen one, with a haptic tick on each. The camera is asked once the swiping stops.
/// VoiceOver sees one adjustable element: swipe up or down to change it.
struct LullabyPicker: View {
    /// What's playing on the camera right now.
    let playing: Lullaby?
    let onPick: (Lullaby?) -> Void

    @State private var selection: String?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .caption) private var itemWidth: CGFloat = 86
    @ScaledMetric(relativeTo: .title3) private var circle: CGFloat = 52
    @ScaledMetric(relativeTo: .caption) private var height: CGFloat = 92

    private struct Choice: Identifiable {
        let id: String
        let lullaby: Lullaby?
        let title: String
        let symbol: String
    }

    private static let off = "off"
    private static let choices: [Choice] = [Choice(id: off, lullaby: nil, title: String(localized: "Off", comment: "Lullaby picker: nothing playing"), symbol: "speaker.slash")]
        + Lullaby.allCases.map { Choice(id: $0.rawValue, lullaby: $0, title: $0.shortTitle, symbol: $0.symbol) }

    var body: some View {
        GeometryReader { geometry in
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 0) {
                    ForEach(Self.choices) { choice in
                        item(choice)
                            .frame(width: itemWidth)
                            .id(choice.id)
                            .onTapGesture { withAnimation(reduceMotion ? nil : .snappy) { selection = choice.id } }
                    }
                }
                .scrollTargetLayout()
            }
            .contentMargins(.horizontal, max(0, (geometry.size.width - itemWidth) / 2), for: .scrollContent)
            .scrollTargetBehavior(.viewAligned)
            .scrollPosition(id: $selection)
        }
        .frame(height: height)
        .sensoryFeedback(.selection, trigger: selection)
        .onAppear { selection = playing?.rawValue ?? Self.off }
        // The camera is asked once the swiping pauses for a moment.
        .task(id: selection) {
            guard let selection, selection != (playing?.rawValue ?? Self.off) else { return }
            try? await Task.sleep(for: .milliseconds(450))
            guard !Task.isCancelled else { return }
            onPick(Lullaby(rawValue: selection))
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Lullaby")
        .accessibilityValue(Self.choices.first { $0.id == selection }?.title ?? "")
        .accessibilityHint("Swipe up or down to choose what plays on the camera")
        .accessibilityAdjustableAction { direction in
            let index = Self.choices.firstIndex { $0.id == selection } ?? 0
            let next = switch direction {
            case .increment: min(index + 1, Self.choices.count - 1)
            case .decrement: max(index - 1, 0)
            @unknown default: index
            }
            selection = Self.choices[next].id
        }
    }

    private func item(_ choice: Choice) -> some View {
        let chosen = choice.id == selection
        return VStack(spacing: 6) {
            Image(systemName: choice.symbol)
                .font(.title3)
                .frame(width: circle, height: circle)
                .foregroundStyle(chosen ? Palette.onAccent : Palette.foreground)
                .background(chosen ? AnyShapeStyle(Palette.accent) : AnyShapeStyle(.white.opacity(0.12)), in: Circle())
            Text(choice.title)
                .font(.caption.weight(chosen ? .semibold : .regular))
                .foregroundStyle(Palette.foreground)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .scaleEffect(chosen || reduceMotion ? 1 : 0.82)
        .opacity(chosen ? 1 : 0.6)
        .animation(reduceMotion ? nil : .snappy, value: chosen)
        .contentShape(Rectangle())
    }
}

/// The names shown on screen. They live in the app (not in `BabyMonitorKit`) so they can be localized.
extension Lullaby {
    /// The full name, for "♪ … is playing" and the Live Activity.
    var localizedTitle: String {
        switch self {
        case .brahms: String(localized: "Brahms", comment: "Lullaby name: Brahms' Lullaby")
        case .twinkle: String(localized: "Twinkle, Twinkle", comment: "Lullaby name: Twinkle, Twinkle, Little Star")
        case .moonlight: String(localized: "By the Light of the Moon", comment: "Lullaby name: Au clair de la lune")
        case .noise: String(localized: "White noise", comment: "Lullaby name: white noise")
        }
    }

    /// A one-word name, for the picker.
    var shortTitle: String {
        switch self {
        case .brahms: String(localized: "Brahms", comment: "Lullaby name: Brahms' Lullaby")
        case .twinkle: String(localized: "Twinkle", comment: "Short lullaby name: Twinkle, Twinkle, Little Star")
        case .moonlight: String(localized: "Moon", comment: "Short lullaby name: Au clair de la lune")
        case .noise: String(localized: "Noise", comment: "Short lullaby name: white noise")
        }
    }

    var symbol: String {
        switch self {
        case .brahms: "music.note"
        case .twinkle: "star"
        case .moonlight: "moon.stars"
        case .noise: "wind"
        }
    }
}
