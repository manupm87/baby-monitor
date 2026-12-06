import BabyMonitorKit
import SwiftUI

/// Elegir lo que suena en la cámara deslizando, como los modos de la app Cámara: la opción del centro
/// es la elegida, con un toque de vibración en cada una. Se pide a la cámara al quedarse quieto.
struct LullabyPicker: View {
    /// Lo que suena ahora en la cámara.
    let playing: Lullaby?
    let onPick: (Lullaby?) -> Void

    @State private var selection: String?
    private static let itemWidth: CGFloat = 86

    private struct Choice: Identifiable {
        let id: String
        let lullaby: Lullaby?
        let title: String
        let symbol: String
    }

    private static let off = "apagado"
    private static let choices: [Choice] = [Choice(id: off, lullaby: nil, title: "Apagado", symbol: "speaker.slash")]
        + Lullaby.allCases.map { Choice(id: $0.rawValue, lullaby: $0, title: $0.shortTitle, symbol: $0.symbol) }

    var body: some View {
        GeometryReader { geometry in
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 0) {
                    ForEach(Self.choices) { choice in
                        item(choice)
                            .frame(width: Self.itemWidth)
                            .id(choice.id)
                            .onTapGesture { withAnimation(.snappy) { selection = choice.id } }
                    }
                }
                .scrollTargetLayout()
            }
            .contentMargins(.horizontal, (geometry.size.width - Self.itemWidth) / 2, for: .scrollContent)
            .scrollTargetBehavior(.viewAligned)
            .scrollPosition(id: $selection)
        }
        .frame(height: 92)
        .sensoryFeedback(.selection, trigger: selection)
        .onAppear { selection = playing?.rawValue ?? Self.off }
        // Se pide a la cámara cuando se deja de deslizar un momento.
        .task(id: selection) {
            guard let selection, selection != (playing?.rawValue ?? Self.off) else { return }
            try? await Task.sleep(for: .milliseconds(450))
            guard !Task.isCancelled else { return }
            onPick(Lullaby(rawValue: selection))
        }
    }

    private func item(_ choice: Choice) -> some View {
        let chosen = choice.id == selection
        return VStack(spacing: 6) {
            Image(systemName: choice.symbol)
                .font(.title3)
                .frame(width: 52, height: 52)
                .foregroundStyle(chosen ? Palette.onAccent : Palette.foreground)
                .background(chosen ? AnyShapeStyle(Palette.accent) : AnyShapeStyle(.white.opacity(0.12)), in: Circle())
            Text(choice.title)
                .font(.caption.weight(chosen ? .semibold : .regular))
                .foregroundStyle(Palette.foreground)
                .lineLimit(1)
        }
        .scaleEffect(chosen ? 1 : 0.82)
        .opacity(chosen ? 1 : 0.6)
        .animation(.snappy, value: chosen)
        .contentShape(Rectangle())
        .accessibilityAddTraits(chosen ? .isSelected : [])
    }
}

extension Lullaby {
    var shortTitle: String {
        switch self {
        case .brahms: "Brahms"
        case .estrellita: "Estrellita"
        case .luna: "Luna"
        case .ruido: "Ruido"
        }
    }

    var symbol: String {
        switch self {
        case .brahms: "music.note"
        case .estrellita: "star"
        case .luna: "moon.stars"
        case .ruido: "wind"
        }
    }
}
