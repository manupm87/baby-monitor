import BabyMonitorKit
import SwiftUI
import WebRTC

struct CameraView: View {
    let controller: CameraController
    /// The link in this camera's QR code.
    let link: URL
    @Environment(AppModel.self) private var model
    /// The QR code comes up on its own in a sheet while there are no viewers; it's swiped down and can
    /// be brought back from the menu. It moves away when someone connects and returns if they all leave.
    @State private var showingQR = false
    @State private var dimmed = false
    @State private var lastTouch = Date()

    private static let dimAfter: TimeInterval = 10


    var body: some View {
        ZStack {
            CameraPreview(session: controller.capturer.captureSession)
                .ignoresSafeArea()

            // While this camera can read QR codes (no viewers), a viewfinder shows where to put another
            // camera's QR code to switch to watching it. With the QR sheet open, in the space above it.
            if controller.viewers == 0, controller.capture == .running {
                QRViewfinder(sheetOpen: showingQR)
                    .allowsHitTesting(false)
            }

            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    statusPill
                    Pill(text: String(localized: "Viewers: \(controller.viewers)"), color: Palette.foreground)
                    Spacer()
                    OptionsMenu {
                        Button("Share Link", systemImage: "square.and.arrow.up") { ShareSheet.share(link: link) }
                        Button("Paste Link to Another Camera", systemImage: "doc.on.clipboard") { model.pasteLink() }
                        if model.house != nil {
                            Button("Watch the Previous Camera Again", systemImage: "eye") { model.watchAgain() }
                        }
                    }
                }
                if let problem = controller.networkProblem ?? problemText {
                    Text(problem)
                        .font(.subheadline)
                        .padding(10)
                        .background(Palette.alert.opacity(0.85), in: RoundedRectangle(cornerRadius: 12))
                }
                Spacer()
                if let playing = controller.lullaby.playing {
                    Button {
                        wake()
                        controller.lullaby.stop()
                    } label: {
                        Label("\(playing.localizedTitle) · Stop", systemImage: "music.note")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(Palette.foreground)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(.black.opacity(0.55), in: Capsule())
                    }
                    .frame(maxWidth: .infinity)
                }
                HStack(spacing: 12) {
                    ActionButton(title: String(localized: "Flip"), symbol: "arrow.triangle.2.circlepath.camera") { controller.flip() }
                    ActionButton(title: String(localized: "Night"), symbol: controller.nightRequested ? "moon.fill" : "moon",
                                 active: controller.nightRequested) {
                        controller.setNight(!controller.nightRequested)
                    }
                    ActionButton(title: String(localized: "Pair"), symbol: "qrcode", active: showingQR) {
                        if showingQR { showingQR = false } else { showQR() }
                    }
                }
                .frame(maxWidth: .infinity)
                Text(nightLine)
                    .font(.footnote)
                    .foregroundStyle(Palette.foreground.opacity(0.8))
                    .frame(maxWidth: .infinity)
                Text("You can lock this phone or switch apps: the sound continues, without the picture.")
                    .font(.footnote)
                    .foregroundStyle(Palette.muted)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
            }
            .padding()

            if dimmed {
                Color.black.ignoresSafeArea()
                VStack {
                    Spacer()
                    Text(dimmedLine)
                        .font(.footnote)
                        .foregroundStyle(Palette.muted.opacity(0.35))
                        .padding(.bottom, 40)
                }
            }
        }
        .contentShape(Rectangle())
        .simultaneousGesture(TapGesture().onEnded { wake() })
        .onAppear {
            controller.start()
            showingQR = controller.viewers == 0
        }
        .onChange(of: controller.viewers) { _, viewers in
            showingQR = viewers == 0
        }
        .sheet(isPresented: $showingQR, onDismiss: { lastTouch = Date() }) {
            QRSheet(link: link)
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
                .presentationBackgroundInteraction(.enabled(upThrough: .medium))
        }
        .onDisappear {
            controller.stop()
            Brightness.restore()
        }
        .task {
            // Dim after 10 s without touching the screen.
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                if !dimmed, !showingQR, Date().timeIntervalSince(lastTouch) > Self.dimAfter {
                    dimmed = true
                    Brightness.dim()
                }
            }
        }
    }

    private func showQR() {
        wake()
        showingQR = true
    }

    private func wake() {
        lastTouch = Date()
        if dimmed {
            dimmed = false
            Brightness.restore()
        }
    }

    private var problemText: String? {
        if controller.microphoneInterrupted { return String(localized: "A call or another app has the microphone: viewers can’t hear anything.") }
        if case let .stopped(reason) = controller.capture {
            let reason = reason.hasSuffix(".") ? String(reason.dropLast()) : reason
            return String(localized: "\(reason). The sound continues, without the picture.")
        }
        return nil
    }

    private var stateText: String {
        if controller.microphoneInterrupted { return String(localized: "No microphone") }
        switch controller.capture {
        case .running: return String(localized: "Streaming")
        case .starting: return String(localized: "Starting…")
        case .stopped: return String(localized: "Sound only")
        }
    }

    private var statusPill: some View {
        let color: Color = if controller.microphoneInterrupted {
            Palette.alert
        } else if controller.capture == .running {
            Palette.ok
        } else {
            Palette.accent
        }
        return Pill(text: stateText, color: color)
    }

    private var nightLine: String {
        if controller.nightRequested && !controller.nightApplied && controller.capture == .running {
            return String(localized: "Night mode: not supported by this camera")
        }
        return controller.nightApplied ? String(localized: "Night mode: on") : String(localized: "Night mode: off")
    }

    private var dimmedLine: String {
        String(localized: "\(stateText) · Viewers: \(controller.viewers)")
    }
}

/// This camera's QR code in a sliding sheet: the other phone scans it with this app (or with the
/// iPhone's Camera app) and starts watching. At half height, the camera stays visible and can be tapped.
struct QRSheet: View {
    let link: URL

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                Text("Watch from Another Phone").font(.headline).padding(.top, 20)
                QRCodeView(text: link.absoluteString)
                    .frame(width: 220, height: 220)
                Text("Open this app on the other phone and point it at this code.")
                    .multilineTextAlignment(.center)
                Button("Share Link", systemImage: "square.and.arrow.up") { ShareSheet.share(link: link) }
                    .buttonStyle(.bordered)
                    .tint(Palette.accent)
                Text("Anyone who scans it and is on your Wi-Fi can see and hear. It’s a homemade aid, not a certified safety device.")
                    .font(.caption)
                    .foregroundStyle(Palette.muted)
                    .multilineTextAlignment(.center)
            }
            .foregroundStyle(Palette.foreground)
            .padding(.horizontal, 24)
        }
    }
}

/// The camera preview, without going through WebRTC.
struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession

    func makeUIView(context: Context) -> RTCCameraPreviewView {
        let view = RTCCameraPreviewView()
        view.captureSession = session
        (view.layer as? AVCaptureVideoPreviewLayer)?.videoGravity = .resizeAspectFill  // full screen, no bars
        return view
    }

    func updateUIView(_ view: RTCCameraPreviewView, context: Context) {}
}

/// Lowers the screen brightness while dimmed, and restores it afterwards.
@MainActor
enum Brightness {
    private static var saved: CGFloat?

    private static var screen: UIScreen? {
        (UIApplication.shared.connectedScenes.first as? UIWindowScene)?.screen
    }

    static func dim() {
        guard let screen, saved == nil else { return }
        saved = screen.brightness
        screen.brightness = 0.02
    }

    static func restore() {
        guard let screen, let saved else { return }
        screen.brightness = saved
        self.saved = nil
    }
}

/// A QR reader frame, with a line explaining what it's for.
struct QRViewfinder: View {
    let sheetOpen: Bool
    @State private var breathe = false

    var body: some View {
        GeometryReader { geometry in
            let height = geometry.size.height
            // With the sheet open (half screen) the top half is free, below the pills.
            let free = sheetOpen ? height / 2 - 70 : height - 260
            let side = max(120, min(210, free - 70))
            let centerY = sheetOpen ? 70 + free / 2 - 14 : height / 2 - 30
            VStack(spacing: 12) {
                ViewfinderCorners()
                    .stroke(Palette.foreground.opacity(0.9), style: StrokeStyle(lineWidth: 4, lineCap: .round, lineJoin: .round))
                    .frame(width: side, height: side)
                    .scaleEffect(breathe ? 1.04 : 0.98)
                    .shadow(color: .black.opacity(0.5), radius: 6)
                Text("To watch another camera, put its QR code here")
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(Palette.foreground)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(.black.opacity(0.55), in: Capsule())
            }
            .position(x: geometry.size.width / 2, y: centerY)
            .animation(.easeInOut(duration: 0.3), value: sheetOpen)
        }
        .onAppear {
            withAnimation(.easeInOut(duration: 1.6).repeatForever()) { breathe = true }
        }
        .accessibilityElement(children: .combine)
    }
}

/// The four corners of a viewfinder.
struct ViewfinderCorners: Shape {
    func path(in rect: CGRect) -> Path {
        let arm = rect.width * 0.22
        let radius = rect.width * 0.08
        var path = Path()
        let corners: [(CGPoint, CGFloat, CGFloat)] = [
            (CGPoint(x: rect.minX, y: rect.minY), 1, 1),
            (CGPoint(x: rect.maxX, y: rect.minY), -1, 1),
            (CGPoint(x: rect.minX, y: rect.maxY), 1, -1),
            (CGPoint(x: rect.maxX, y: rect.maxY), -1, -1),
        ]
        for (corner, dx, dy) in corners {
            path.move(to: CGPoint(x: corner.x, y: corner.y + dy * arm))
            path.addLine(to: CGPoint(x: corner.x, y: corner.y + dy * radius))
            path.addQuadCurve(to: CGPoint(x: corner.x + dx * radius, y: corner.y), control: corner)
            path.addLine(to: CGPoint(x: corner.x + dx * arm, y: corner.y))
        }
        return path
    }
}
