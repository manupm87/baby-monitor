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
                if let problem = controller.networkProblem ?? problemText {
                    Text(problem)
                        .font(.subheadline)
                        .padding(10)
                        .background(Palette.alert.opacity(0.85), in: RoundedRectangle(cornerRadius: 12))
                }
                Spacer()
                HStack(spacing: 12) {
                    ActionButton(title: "Girar", symbol: "arrow.triangle.2.circlepath.camera") { controller.flip() }
                    ActionButton(title: "Noche", symbol: controller.nightRequested ? "moon.fill" : "moon",
                                 active: controller.nightRequested) {
                        controller.setNight(!controller.nightRequested)
                    }
                    ActionButton(title: "Añadir", symbol: "qrcode") { showingQR = true }
                }
                .frame(maxWidth: .infinity)
                Text(nightLine)
                    .font(.footnote)
                    .foregroundStyle(Palette.foreground.opacity(0.8))
                    .frame(maxWidth: .infinity)
                Text("Puedes bloquear este móvil o cambiar de app: sigue el sonido, sin imagen.")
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

    private var problemText: String? {
        if controller.microphoneInterrupted { return "Una llamada u otra app tiene el micrófono: los espectadores no oyen nada." }
        if case let .stopped(reason) = controller.capture { return "\(reason). Sigue el sonido, sin imagen." }
        return nil
    }

    private var stateText: String {
        if controller.microphoneInterrupted { return "Sin micrófono" }
        switch controller.capture {
        case .running: return "Emitiendo"
        case .starting: return "Arrancando…"
        case .stopped: return "Solo sonido"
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
            return "Modo noche: la cámara no lo admite"
        }
        return controller.nightApplied ? "Modo noche: activado" : "Modo noche: desactivado"
    }

    private var dimmedLine: String {
        "\(stateText) · Espectadores: \(controller.viewers)"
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
        (view.layer as? AVCaptureVideoPreviewLayer)?.videoGravity = .resizeAspectFill  // toda la pantalla, sin franjas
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
