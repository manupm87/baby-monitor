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

struct RoundButton: View {
    let symbol: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.headline)
                .foregroundStyle(Palette.foreground)
                .frame(width: 40, height: 40)
                .background(.black.opacity(0.55), in: Circle())
        }
        .accessibilityLabel("Volver")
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
            .foregroundStyle(active ? Color(red: 0x2b / 255, green: 0x1a / 255, blue: 0x04 / 255) : Palette.foreground)
            .frame(width: 88, height: 70)
            .background(active ? AnyShapeStyle(Palette.accent) : AnyShapeStyle(.black.opacity(0.55)),
                        in: RoundedRectangle(cornerRadius: 16))
        }
        .accessibilityAddTraits(active ? .isSelected : [])
    }
}
