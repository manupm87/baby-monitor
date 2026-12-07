@preconcurrency import AVFoundation
import BabyMonitorKit
import SwiftUI

/// The first launch: what the app is, where this phone is, and what iOS is about to ask and why.
/// Shown once; afterwards the app opens in the last mode used.
struct WelcomeView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var step = Step.choose

    enum Step {
        /// "Where is this phone?"
        case choose
        /// In the baby's room: what the camera will ask for, before iOS asks.
        case camera
        /// With me: how to pair with the camera.
        case pair
    }

    var body: some View {
        ZStack(alignment: .top) {
            Palette.background.ignoresSafeArea()
            Group {
                switch step {
                case .choose: ChooseStep(step: $step)
                case .camera: CameraStep(step: $step)
                case .pair: PairStep(step: $step)
                }
            }
            .transition(.opacity)
            NoticeBanner()
                .padding()
        }
        .foregroundStyle(Palette.foreground)
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.25), value: step)
        .animation(.default, value: model.notice)
    }
}

/// The disclaimer, small, at the bottom of each step.
private struct Disclaimer: View {
    var body: some View {
        Text("It’s a homemade aid, not a certified safety device.")
            .font(.footnote)
            .foregroundStyle(Palette.muted)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity)
    }
}

/// A step's scrolling page, at a readable width.
private struct StepPage<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) { content }
                .frame(maxWidth: 520)
                .padding(.horizontal, 24)
                .padding(.vertical, 28)
                .frame(maxWidth: .infinity)
        }
        .scrollBounceBehavior(.basedOnSize)
    }
}

private struct BackButton: View {
    @Binding var step: WelcomeView.Step

    var body: some View {
        Button { step = .choose } label: {
            Label("Back", systemImage: "chevron.backward")
                .font(.body.weight(.medium))
                .frame(minHeight: 44)
                .contentShape(Rectangle())
        }
        .foregroundStyle(Palette.accent)
    }
}

// MARK: Steps

private struct ChooseStep: View {
    @Binding var step: WelcomeView.Step

    var body: some View {
        StepPage {
            VStack(spacing: 12) {
                AppMark(side: 96)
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
            .padding(.bottom, 12)

            Text("Where is this phone?")
                .font(.title2.weight(.semibold))
                .accessibilityAddTraits(.isHeader)
            ChoiceButton(title: String(localized: "In the Baby’s Room"),
                         subtitle: String(localized: "This phone becomes the camera"),
                         symbol: "video.fill") { step = .camera }
            ChoiceButton(title: String(localized: "With Me"),
                         subtitle: String(localized: "Watch and listen from another room"),
                         symbol: "iphone.radiowaves.left.and.right") { step = .pair }
            Disclaimer()
                .padding(.top, 8)
        }
    }
}

/// A large choice: a symbol, its name and a line under it.
private struct ChoiceButton: View {
    let title: String
    let subtitle: String
    let symbol: String
    let action: () -> Void
    @ScaledMetric(relativeTo: .title2) private var symbolSide: CGFloat = 44

    var body: some View {
        Button(action: action) {
            HStack(spacing: 16) {
                Image(systemName: symbol)
                    .font(.title2)
                    .foregroundStyle(Palette.accent)
                    .frame(width: symbolSide, height: symbolSide)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 4) {
                    Text(title)
                        .font(.headline)
                        .foregroundStyle(Palette.foreground)
                    Text(subtitle)
                        .font(.subheadline)
                        .foregroundStyle(Palette.muted)
                }
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                Image(systemName: "chevron.forward")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(Palette.muted)
                    .accessibilityHidden(true)
            }
            .padding(18)
            .frame(maxWidth: .infinity, minHeight: 88, alignment: .leading)
            .background(Palette.surface, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(title)
        .accessibilityHint(subtitle)
        .accessibilityAddTraits(.isButton)
    }
}

/// One permission iOS is about to ask for, and why.
private struct PermissionRow: View {
    let symbol: String
    let title: String
    let reason: String
    @ScaledMetric(relativeTo: .title3) private var symbolSide: CGFloat = 36

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: symbol)
                .font(.title3)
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

/// A wide button: filled (the main action) or plain on the surface color.
private struct WideButton: View {
    let title: String
    let symbol: String
    var prominent = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Label(title, systemImage: symbol)
                .font(.headline)
                .multilineTextAlignment(.center)
                .foregroundStyle(prominent ? Palette.onAccent : Palette.foreground)
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .frame(maxWidth: .infinity, minHeight: 52)
                .background(prominent ? Palette.accent : Palette.surface, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                .contentShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
        .buttonStyle(.plain)
    }
}

/// In the baby's room: say plainly what iOS will ask for, then start the camera (and the prompts).
private struct CameraStep: View {
    @Binding var step: WelcomeView.Step
    @Environment(AppModel.self) private var model

    var body: some View {
        StepPage {
            BackButton(step: $step)
            Text("This Phone Becomes the Camera")
                .font(.title.weight(.bold))
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            Text("Next, iOS asks for three permissions:")
                .font(.body)
                .fixedSize(horizontal: false, vertical: true)
            VStack(alignment: .leading, spacing: 18) {
                PermissionRow(symbol: "camera.fill", title: String(localized: "Camera"),
                              reason: String(localized: "To see your baby."))
                PermissionRow(symbol: "mic.fill", title: String(localized: "Microphone"),
                              reason: String(localized: "To hear your baby."))
                PermissionRow(symbol: "wifi", title: String(localized: "Local Network"),
                              reason: String(localized: "So the phones find each other on your Wi-Fi."))
            }
            Text("Nothing is sent to the internet or recorded.")
                .font(.subheadline)
                .foregroundStyle(Palette.muted)
                .fixedSize(horizontal: false, vertical: true)
            WideButton(title: String(localized: "Continue"), symbol: "video.fill", prominent: true) {
                model.useAsCamera()
            }
            .padding(.top, 4)
            Disclaimer()
        }
    }
}

/// With me: pair with the camera by scanning its QR code here, or by pasting its link.
private struct PairStep: View {
    @Binding var step: WelcomeView.Step
    @Environment(AppModel.self) private var model
    @State private var scanner = ScannerState.idle
    @State private var lastCode: (text: String, at: Date)?
    @ScaledMetric(relativeTo: .body) private var viewfinderSide: CGFloat = 240

    enum ScannerState {
        case idle, scanning, denied, unavailable
    }

    var body: some View {
        StepPage {
            BackButton(step: $step)
            Text("Pair with the Camera")
                .font(.title.weight(.bold))
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            VStack(alignment: .leading, spacing: 14) {
                NumberedStep(number: 1, text: String(localized: "On the phone in the baby’s room, open Nana and choose In the Baby’s Room. Its QR code appears."))
                NumberedStep(number: 2, text: String(localized: "Scan that QR code with this phone."))
            }
            scannerArea
            WideButton(title: String(localized: "Paste Link"), symbol: "doc.on.clipboard") { model.pasteLink() }
            Text("Got the link in a message? Copy it, then tap Paste Link. When this phone starts watching, iOS asks for Local Network access so it can find the camera on your Wi-Fi.")
                .font(.subheadline)
                .foregroundStyle(Palette.muted)
                .fixedSize(horizontal: false, vertical: true)
            Disclaimer()
        }
    }

    @ViewBuilder private var scannerArea: some View {
        switch scanner {
        case .idle:
            WideButton(title: String(localized: "Scan QR Code"), symbol: "qrcode.viewfinder", prominent: true) { startScanning() }
            Text("The camera is used only to read the code.")
                .font(.footnote)
                .foregroundStyle(Palette.muted)
                .fixedSize(horizontal: false, vertical: true)
        case .scanning:
            QRScanner { read($0) }
                .frame(width: viewfinderSide, height: viewfinderSide)
                .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                .overlay {
                    ViewfinderCorners()
                        .stroke(Palette.foreground.opacity(0.9), style: StrokeStyle(lineWidth: 4, lineCap: .round, lineJoin: .round))
                        .padding(24)
                }
                .frame(maxWidth: .infinity)
                .accessibilityElement()
                .accessibilityLabel("QR code scanner")
                .accessibilityHint("Point this phone at the camera’s QR code")
        case .denied:
            ProblemView(problem: Problem(text: String(localized: "Camera access is off, so this phone can’t scan. Turn it on in Settings, or scan the QR code with the iPhone Camera app."),
                                         opensSettings: true))
        case .unavailable:
            ProblemView(problem: Problem(text: String(localized: "This phone’s camera isn’t available. Scan the QR code with the iPhone Camera app, or use Paste Link.")))
        }
    }

    private func startScanning() {
        guard AVCaptureDevice.default(for: .video) != nil else {
            scanner = .unavailable
            return
        }
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            scanner = .scanning
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { granted in
                DispatchQueue.main.async { scanner = granted ? .scanning : .denied }
            }
        default:
            scanner = .denied
        }
    }

    /// The same code is seen many times a second: act on it once, and again only after a pause.
    private func read(_ code: String) {
        if let lastCode, lastCode.text == code, Date().timeIntervalSince(lastCode.at) < 4 { return }
        lastCode = (code, Date())
        guard let key = PairingLink.key(from: code) else {
            model.show(String(localized: "That QR code isn’t from a Nana camera."))
            return
        }
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        model.open(key: key)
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

// MARK: Scanner

/// Reads QR codes with the back camera, only to pair: nothing is streamed or saved.
struct QRScanner: UIViewRepresentable {
    let onCode: (String) -> Void

    func makeUIView(context: Context) -> ScannerView {
        let view = ScannerView()
        view.onCode = onCode
        view.start()
        return view
    }

    func updateUIView(_ view: ScannerView, context: Context) {
        view.onCode = onCode
    }

    static func dismantleUIView(_ view: ScannerView, coordinator: ()) {
        view.stop()
    }
}

final class ScannerView: UIView {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }

    var onCode: ((String) -> Void)? {
        didSet { delegate.onCode = onCode }
    }

    private let session = AVCaptureSession()
    private let delegate = CodeDelegate()
    private let queue = DispatchQueue(label: "bm.pair-scanner")

    func start() {
        guard let preview = layer as? AVCaptureVideoPreviewLayer else { return }
        preview.session = session
        preview.videoGravity = .resizeAspectFill
        backgroundColor = .black
        let session = session
        let delegate = delegate
        queue.async {
            guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back)
                ?? AVCaptureDevice.default(for: .video),
                let input = try? AVCaptureDeviceInput(device: device)
            else { return }
            let output = AVCaptureMetadataOutput()
            session.beginConfiguration()
            if session.canAddInput(input) { session.addInput(input) }
            if session.canAddOutput(output) { session.addOutput(output) }
            if output.availableMetadataObjectTypes.contains(.qr) {
                output.metadataObjectTypes = [.qr]
                output.setMetadataObjectsDelegate(delegate, queue: .main)
            }
            session.commitConfiguration()
            session.startRunning()
        }
    }

    func stop() {
        delegate.onCode = nil
        let session = session
        queue.async { session.stopRunning() }
    }
}

/// Receives the QR codes the scanner sees (on the main thread).
private final class CodeDelegate: NSObject, AVCaptureMetadataOutputObjectsDelegate {
    var onCode: ((String) -> Void)?

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject],
                        from connection: AVCaptureConnection) {
        for case let code as AVMetadataMachineReadableCodeObject in objects {
            if let value = code.stringValue { onCode?(value) }
        }
    }
}

#Preview {
    WelcomeView()
        .environment(AppModel())
        .preferredColorScheme(.dark)
}
