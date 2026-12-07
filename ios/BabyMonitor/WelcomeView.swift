import SwiftUI

/// The first launch, on one page: what the app is, how the two phones work together, and what iOS is
/// about to ask and why. "Start" turns this phone into the camera; any phone can switch to watching
/// later from the ••• menu, so there's no choice to make here. Shown once.
struct WelcomeView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        ZStack {
            Palette.background.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    header
                    section(String(localized: "How It Works")) {
                        NumberedStep(number: 1, text: String(localized: "Leave this phone in the baby’s room: it becomes the camera."))
                        NumberedStep(number: 2, text: String(localized: "On your phone, open Nana too and point it at the QR code this one shows. That’s it: you’ll see and hear the baby."))
                        NumberedStep(number: 3, text: String(localized: "Any phone can switch between camera and viewer from the ••• menu."))
                    }
                    section(String(localized: "Next, iOS Asks For")) {
                        PermissionRow(symbol: "camera.fill", title: String(localized: "Camera"),
                                      reason: String(localized: "To see your baby."))
                        PermissionRow(symbol: "mic.fill", title: String(localized: "Microphone"),
                                      reason: String(localized: "To hear your baby."))
                        PermissionRow(symbol: "wifi", title: String(localized: "Local Network"),
                                      reason: String(localized: "So the phones find each other on your Wi-Fi."))
                        Text("Nothing is sent to the internet or recorded.")
                            .font(.subheadline)
                            .foregroundStyle(Palette.muted)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Text("It’s a homemade aid, not a certified safety device.")
                        .font(.footnote)
                        .foregroundStyle(Palette.muted)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity)
                }
                .frame(maxWidth: 520)
                .padding(.horizontal, 24)
                .padding(.vertical, 28)
                .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
            // Always in reach, however long the page is with large text.
            .safeAreaInset(edge: .bottom) {
                StartButton { model.useAsCamera() }
                    .frame(maxWidth: 520)
                    .padding(.horizontal, 24)
                    .padding(.top, 12)
                    .padding(.bottom, 8)
                    .frame(maxWidth: .infinity)
                    .background(Palette.background)
            }
        }
        .foregroundStyle(Palette.foreground)
    }

    private var header: some View {
        VStack(spacing: 12) {
            AppMark(side: 72)
            Text(verbatim: "Nana")
                .font(.largeTitle.weight(.bold))
                .accessibilityAddTraits(.isHeader)
            Text("Two phones, one home Wi-Fi. Video and sound never leave your network.")
                .font(.title3)
                .foregroundStyle(Palette.muted)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity)
    }

    private func section(_ title: String, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(title)
                .font(.title3.weight(.semibold))
                .accessibilityAddTraits(.isHeader)
            content()
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    }
}

/// One permission iOS is about to ask for, and why.
private struct PermissionRow: View {
    let symbol: String
    let title: String
    let reason: String
    @ScaledMetric(relativeTo: .title3) private var symbolSide: CGFloat = 28

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: symbol)
                .font(.headline)
                .foregroundStyle(Palette.accent)
                .frame(width: symbolSide)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.headline)
                Text(reason)
                    .font(.subheadline)
                    .foregroundStyle(Palette.muted)
            }
            .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }
}

private struct NumberedStep: View {
    let number: Int
    let text: String
    @ScaledMetric(relativeTo: .subheadline) private var side: CGFloat = 28

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(number, format: .number)
                .font(.subheadline.weight(.bold))
                .foregroundStyle(Palette.onAccent)
                .frame(width: side, height: side)
                .background(Palette.accent, in: Circle())
                .accessibilityHidden(true)
            Text(text)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(String(localized: "Step \(number): \(text)"))
    }
}

/// The page's one action: become the camera (iOS then asks for the permissions).
private struct StartButton: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text("Start")
                .font(.headline)
                .foregroundStyle(Palette.onAccent)
                .padding(.vertical, 12)
                .frame(maxWidth: .infinity, minHeight: 52)
                .background(Palette.accent, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .contentShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
        .buttonStyle(.plain)
    }
}

#Preview {
    WelcomeView()
        .environment(AppModel())
        .preferredColorScheme(.dark)
}
