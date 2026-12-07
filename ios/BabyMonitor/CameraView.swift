import BabyMonitorKit
import SwiftUI
import WebRTC

struct CameraView: View {
    let controller: CameraController
    /// The link in this camera's QR code.
    let link: URL
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase
    /// The QR code comes up on its own in a sheet while there are no viewers; it's swiped down and can
    /// be brought back from the menu. It moves away when someone connects and returns if they all leave.
    @State private var showingQR = false
    @State private var dimmed = false
    @State private var lastTouch = Date()
    /// "Watch Another Camera…" with no working camera to scan with: how else to do it.
    @State private var explainingScan = false
    /// "New QR Code…": asking first, and asking once the QR sheet has gone (one presentation at a time).
    @State private var confirmingNewQR = false
    @State private var newQRAfterSheet = false

    private static let dimAfter: TimeInterval = 10

    var body: some View {
        ZStack {
            CameraPreview(session: controller.capturer.captureSession)
                .ignoresSafeArea()
                .accessibilityHidden(true)

            // While this camera can read QR codes (no viewers, or asked to), a viewfinder shows where to
            // put another camera's QR code to switch to watching it. With the QR sheet open, in the space above it.
            if controller.viewers == 0 || controller.scanRequested, controller.capture == .running {
                QRViewfinder(sheetOpen: showingQR)
                    .allowsHitTesting(false)
            }

            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .top, spacing: 8) {
                    PillRow {
                        statusPill
                        Pill(text: String(localized: "Viewers: \(controller.viewers)"), color: Palette.foreground)
                    }
                    Spacer(minLength: 0)
                    OptionsMenu {
                        Button("Share Link", systemImage: "square.and.arrow.up") { ShareSheet.share(link: link) }
                        Button("Watch Another Camera…", systemImage: "qrcode.viewfinder") { watchAnother() }
                        Button("Paste Link to Another Camera", systemImage: "doc.on.clipboard") { model.pasteLink() }
                        if model.house != nil {
                            Button("Watch the Previous Camera Again", systemImage: "eye") { model.watchAgain() }
                        }
                        Divider()
                        Button("New QR Code…", systemImage: "arrow.triangle.2.circlepath") { askNewQR() }
                    }
                }
                NoticeBanner()
                ForEach(problems, id: \.text) { problem in
                    ProblemView(problem: problem, background: Palette.alert)
                }
                ForEach(powerWarnings, id: \.text) { warning in
                    ProblemView(problem: warning, background: Palette.accent, foreground: Palette.onAccent)
                }
                if controller.scanRequested, controller.viewers > 0 {
                    Button("Stop Scanning", systemImage: "xmark") { controller.scanRequested = false }
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Palette.foreground)
                        .padding(.horizontal, 14)
                        .frame(minHeight: 44)
                        .videoBacking(Capsule())
                        .frame(maxWidth: .infinity)
                }
                Spacer()
                Group {
                    if let playing = controller.lullaby.playing {
                        Button {
                            wake()
                            controller.lullaby.stop()
                        } label: {
                            Label("\(playing.localizedTitle) · Stop", systemImage: "music.note")
                                .font(.subheadline.weight(.medium))
                                .foregroundStyle(Palette.foreground)
                                .padding(.horizontal, 16)
                                .frame(minHeight: 44)
                                .videoBacking(Capsule())
                        }
                        .accessibilityLabel(String(localized: "Stop \(playing.localizedTitle)"))
                        .accessibilityShowsLargeContentViewer()
                        .frame(maxWidth: .infinity)
                    }
                    HStack(spacing: 12) {
                        ActionButton(title: String(localized: "Flip"), symbol: "arrow.triangle.2.circlepath.camera",
                                     accessibilityLabel: String(localized: "Switch Camera")) { controller.flip() }
                        ActionButton(title: String(localized: "Night"), symbol: controller.nightRequested ? "moon.fill" : "moon",
                                     active: controller.nightRequested,
                                     accessibilityLabel: String(localized: "Night Mode"),
                                     accessibilityValue: controller.nightRequested ? String(localized: "On") : String(localized: "Off")) {
                            controller.setNight(!controller.nightRequested)
                        }
                        ActionButton(title: String(localized: "Pair"), symbol: "qrcode", active: showingQR,
                                     accessibilityLabel: String(localized: "Show Pairing QR Code")) {
                            if showingQR { showingQR = false } else { showQR() }
                        }
                    }
                    .frame(maxWidth: .infinity)
                    VStack(spacing: 4) {
                        Text(nightLine)
                            .foregroundStyle(Palette.foreground)
                        Text("You can lock this phone or switch apps: the sound continues, without the picture.")
                            .foregroundStyle(Palette.muted)
                    }
                    .font(.footnote)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .videoBacking(RoundedRectangle(cornerRadius: 12))
                    .frame(maxWidth: .infinity)
                }
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            }
            .padding()

            if dimmed {
                Color.black.ignoresSafeArea()
                VStack {
                    Spacer()
                    Text(dimmedLine)
                        .font(.footnote)
                        .foregroundStyle(Palette.muted)
                        .multilineTextAlignment(.center)
                        .padding(.bottom, 40)
                }
                .accessibilityElement(children: .combine)
                .accessibilityHint("Tap to wake the screen")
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
            if viewers == 0 { controller.scanRequested = false }
        }
        // A problem wakes the screen: it has to be seen.
        .onChange(of: problems) { _, problems in
            if !problems.isEmpty { wake() }
        }
        .onChange(of: scenePhase) { _, phase in
            // Brightness belongs to the whole phone: give it back on leaving the app.
            if phase != .active { undim() }
            if phase == .active { lastTouch = Date() }
        }
        .sheet(isPresented: $showingQR, onDismiss: {
            lastTouch = Date()
            if newQRAfterSheet {
                newQRAfterSheet = false
                confirmingNewQR = true
            }
        }) {
            QRSheet(link: link)
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
                .presentationBackgroundInteraction(.enabled(upThrough: .medium))
        }
        .confirmationDialog("New QR code?", isPresented: $confirmingNewQR, titleVisibility: .visible) {
            Button("New QR Code", role: .destructive) { model.renewCameraKey() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Everyone watching is disconnected and has to scan the new QR code. Use it if a link was shared with someone who shouldn’t have it.")
        }
        .alert("Watch Another Camera", isPresented: $explainingScan) {
            Button("Paste Link") { model.pasteLink() }
            Button("OK", role: .cancel) {}
        } message: {
            Text("This phone’s camera isn’t working, so it can’t scan. Scan the other camera’s QR code with the iPhone Camera app, or copy its link and tap Paste Link.")
        }
        .onDisappear {
            controller.stop()
            Brightness.restore()
        }
        .task {
            // Dim after 10 s without touching the screen, unless there's a problem to see.
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                if !dimmed, !showingQR, problems.isEmpty, scenePhase == .active,
                   Date().timeIntervalSince(lastTouch) > Self.dimAfter {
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

    /// Asks before replacing the QR code; the QR sheet goes first, so the question can be shown.
    private func askNewQR() {
        wake()
        if showingQR {
            newQRAfterSheet = true
            showingQR = false
        } else {
            confirmingNewQR = true
        }
    }

    /// Scans with this camera if it works; otherwise explains the other ways.
    private func watchAnother() {
        wake()
        guard controller.capture == .running else {
            explainingScan = true
            return
        }
        showingQR = false
        controller.scanRequested = true
        model.show(String(localized: "Point this phone at the other camera’s QR code."))
    }

    private func wake() {
        lastTouch = Date()
        undim()
    }

    private func undim() {
        if dimmed {
            dimmed = false
            Brightness.restore()
        }
    }

    /// What's wrong, most important first: permissions, the network, the microphone, the picture.
    private var problems: [Problem] {
        var problems: [Problem] = []
        if controller.microphoneDenied {
            problems.append(Problem(text: String(localized: "Microphone access is off, so viewers can’t hear anything. Turn it on in Settings."),
                                    opensSettings: true))
        }
        if controller.cameraDenied {
            problems.append(Problem(text: String(localized: "Camera access is off. Turn it on in Settings to send the picture. The sound continues."),
                                    opensSettings: true))
        }
        if let problem = controller.networkProblem { problems.append(problem) }
        if controller.microphoneInterrupted {
            problems.append(Problem(text: String(localized: "A call or another app has the microphone: viewers can’t hear anything.")))
        }
        if !controller.cameraDenied, case let .stopped(issue) = controller.capture {
            let why = issue == .splitView
                ? String(localized: "\(issue.localizedSentence) Use the app full screen.", comment: "Split View: the reason, then what to do")
                : issue.localizedSentence
            problems.append(Problem(text: String(localized: "\(why) The sound continues, without the picture.")))
        }
        return problems
    }

    /// Battery and heat. Unlike `problems` they don't wake the screen or keep it bright: that would
    /// drain and heat the phone further. The viewers are warned too.
    private var powerWarnings: [Problem] {
        var warnings: [Problem] = []
        if controller.overheating {
            warnings.append(Problem(text: String(localized: "This phone is too hot and the camera may stop. Move it out of the sun and away from heat, and take it out of its case.")))
        }
        if controller.batteryLow {
            warnings.append(Problem(text: String(localized: "Battery low: plug in this phone so it lasts the night.")))
        }
        return warnings
    }

    private var stateText: String {
        if controller.microphoneInterrupted || controller.microphoneDenied { return String(localized: "No microphone") }
        switch controller.capture {
        case .running: return String(localized: "Streaming")
        case .starting: return String(localized: "Starting…")
        case .stopped: return String(localized: "Sound only")
        }
    }

    private var statusPill: some View {
        let color: Color = if controller.microphoneInterrupted || controller.microphoneDenied {
            Palette.alert
        } else if controller.capture == .running {
            Palette.ok
        } else {
            Palette.accent
        }
        return Pill(text: stateText, color: color, busy: controller.capture == .starting)
    }

    private var nightLine: String {
        if controller.nightRequested && !controller.nightApplied && controller.capture == .running {
            return String(localized: "Night mode: not supported by this camera")
        }
        return controller.nightApplied ? String(localized: "Night mode: on") : String(localized: "Night mode: off")
    }

    private var dimmedLine: String {
        let line = String(localized: "\(stateText) · Viewers: \(controller.viewers)")
        return powerWarnings.isEmpty ? line : line + "\n" + powerWarnings.map(\.text).joined(separator: "\n")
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
                    .controlSize(.large)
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
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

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
                    .fixedSize(horizontal: false, vertical: true)
                    .multilineTextAlignment(.center)
                    .videoBacking(Capsule())
            }
            .position(x: geometry.size.width / 2, y: centerY)
            .animation(.easeInOut(duration: 0.3), value: sheetOpen)
        }
        .onAppear {
            // A slow "breathing" to draw the eye, except with Reduce Motion.
            guard !reduceMotion else { return }
            withAnimation(.easeInOut(duration: 1.6).repeatForever()) { breathe = true }
        }
        .onChange(of: reduceMotion) { _, reduce in
            if reduce { withAnimation(nil) { breathe = false } }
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
