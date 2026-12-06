import SwiftUI

struct Pill: View {
    let text: String
    let color: Color

    var body: some View {
        HStack(spacing: 6) {
            Circle().fill(color).frame(width: 8, height: 8)
            Text(text).font(.subheadline.weight(.medium))
        }
        .foregroundStyle(Palette.foreground)
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .background(.black.opacity(0.55), in: Capsule())
    }
}

struct ActionButton: View {
    let title: String
    let symbol: String
    var active = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 6) {
                Image(systemName: symbol).font(.title2)
                Text(title).font(.footnote.weight(.medium))
            }
            .foregroundStyle(active ? Palette.onAccent : Palette.foreground)
            .frame(width: 88, height: 70)
            .background(active ? AnyShapeStyle(Palette.accent) : AnyShapeStyle(.black.opacity(0.55)),
                        in: RoundedRectangle(cornerRadius: 16))
        }
        .accessibilityAddTraits(active ? .isSelected : [])
    }
}

/// Un botón redondo pequeño con su nombre debajo (la fila del espectador).
struct RoundControl: View {
    let title: String
    let symbol: String
    var active = false
    var tint = Palette.accent
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Face(title: title, symbol: symbol, active: active, tint: tint)
        }
        .accessibilityAddTraits(active ? .isSelected : [])
    }

    struct Face: View {
        let title: String
        let symbol: String
        var active = false
        var tint = Palette.accent
        @Environment(\.isEnabled) private var enabled

        var body: some View {
            VStack(spacing: 6) {
                Image(systemName: symbol)
                    .font(.title3)
                    .frame(width: 54, height: 54)
                    .foregroundStyle(active ? (tint == Palette.alert ? .white : Palette.onAccent) : Palette.foreground)
                    .background(active ? AnyShapeStyle(tint) : AnyShapeStyle(.black.opacity(0.55)), in: Circle())
                Text(title)
                    .font(.caption.weight(.medium))
                    .monospacedDigit()
                    .foregroundStyle(Palette.foreground)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity)
            .opacity(enabled ? 1 : 0.35)
        }
    }
}

/// Mantener pulsado para hablar, como un walkie.
struct TalkButton: View {
    let talking: Bool
    let onChange: (Bool) -> Void
    @State private var pressed = false
    @Environment(\.isEnabled) private var enabled

    var body: some View {
        VStack(spacing: 6) {
            Image(systemName: talking ? "mic.fill" : "mic")
                .font(.title)
                .frame(width: 74, height: 74)
                .foregroundStyle(talking ? Palette.onAccent : Palette.foreground)
                .background(talking ? AnyShapeStyle(Palette.accent) : AnyShapeStyle(.black.opacity(0.55)), in: Circle())
                .scaleEffect(pressed ? 1.08 : 1)
                .animation(.easeOut(duration: 0.15), value: pressed)
            Text(talking ? "Hablando" : "Hablar")
                .font(.caption.weight(.medium))
                .foregroundStyle(Palette.foreground)
        }
        .frame(maxWidth: .infinity)
        .opacity(enabled ? 1 : 0.35)
        .contentShape(Rectangle())
        .gesture(
            DragGesture(minimumDistance: 0)
                .onChanged { _ in
                    guard enabled, !pressed else { return }
                    pressed = true
                    onChange(true)
                }
                .onEnded { _ in
                    guard pressed else { return }
                    pressed = false
                    onChange(false)
                }
        )
        .accessibilityLabel("Hablar")
        .accessibilityHint("Mantén pulsado para hablar al bebé")
    }
}
