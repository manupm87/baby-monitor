import BabyMonitorKit
import SwiftUI
import WebRTC

struct CameraView: View {
    let house: HouseKey
    let onBack: () -> Void

    let controller: CameraController
    @State private var showingQR = false
    @State private var dimmed = false
    @State private var lastTouch = Date()

    private static let qrShownKey = "bm.qrVisto"
    private static let dimAfter: TimeInterval = 10

    init(controller: CameraController, house: HouseKey, onBack: @escaping () -> Void) {
        self.controller = controller
        self.house = house
        self.onBack = onBack
    }

    var body: some View {
        ZStack {
            CameraPreview(session: controller.capturer.captureSession)
                .ignoresSafeArea()

            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    RoundButton(symbol: "chevron.left", action: onBack)
                    statusPill
                    Pill(text: "Espectadores: \(controller.viewers)", color: Palette.foreground)
                    Spacer()
                }
                if let problem = controller.networkProblem ?? stoppedReason {
                    Text(problem)
                        .font(.subheadline)
                        .padding(10)
                        .background(Palette.alert.opacity(0.85), in: RoundedRectangle(cornerRadius: 12))
                }
                Spacer()
                HStack(spacing: 12) {
                    ActionButton(title: "Girar", symbol: "arrow.triangle.2.circlepath.camera") { controller.flip() }
                    ActionButton(title: "Añadir", symbol: "qrcode") { showingQR = true }
                }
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
            if !UserDefaults.standard.bool(forKey: Self.qrShownKey) {
                UserDefaults.standard.set(true, forKey: Self.qrShownKey)
                showingQR = true
            }
        }
        .onDisappear {
            controller.stop()
            Brightness.restore()
        }
        .task {
            // Atenuar a los 10 s sin tocar la pantalla.
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                if !dimmed, !showingQR, Date().timeIntervalSince(lastTouch) > Self.dimAfter {
                    dimmed = true
                    Brightness.dim()
                }
            }
        }
        .sheet(isPresented: $showingQR, onDismiss: { lastTouch = Date() }) {
            AddViewerSheet(link: PairingLink.url(for: house))
                .presentationDetents([.large])
        }
    }

    private func wake() {
        lastTouch = Date()
        if dimmed {
            dimmed = false
            Brightness.restore()
        }
    }

    private var stoppedReason: String? {
        if case let .stopped(reason) = controller.capture { return reason }
        return nil
    }

    private var statusPill: some View {
        switch controller.capture {
        case .running: Pill(text: "Emitiendo", color: Palette.ok)
        case .starting: Pill(text: "Arrancando…", color: Palette.muted)
        case .stopped: Pill(text: "Detenida", color: Palette.alert)
        }
    }

    private var dimmedLine: String {
        let state = controller.capture == .running ? "Emitiendo" : "Detenida"
        return "\(state) · Espectadores: \(controller.viewers)"
    }
}

struct AddViewerSheet: View {
    let link: URL
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            VStack(spacing: 20) {
                QRCodeView(text: link.absoluteString)
                    .frame(maxWidth: 300)
                Text("Escanéalo con la cámara del otro dispositivo, que tenga esta app instalada.")
                    .multilineTextAlignment(.center)
                    .foregroundStyle(Palette.muted)
                ShareLink(item: link) {
                    Label("Compartir enlace", systemImage: "square.and.arrow.up")
                }
                Text("Quien tenga este enlace y esté en tu wifi puede ver y oír.")
                    .font(.footnote)
                    .foregroundStyle(Palette.muted)
                Spacer()
            }
            .padding()
            .navigationTitle("Añadir espectador")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Cerrar") { dismiss() } }
        }
        .task {
            try? await Task.sleep(for: .seconds(60))
            dismiss()
        }
    }
}

/// La vista previa de la cámara, sin pasar por WebRTC.
struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession

    func makeUIView(context: Context) -> RTCCameraPreviewView {
        let view = RTCCameraPreviewView()
        view.captureSession = session
        return view
    }

    func updateUIView(_ view: RTCCameraPreviewView, context: Context) {}
}

/// Bajar el brillo de la pantalla mientras está atenuada, y devolverlo después.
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
