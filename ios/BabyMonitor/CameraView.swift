import BabyMonitorKit
import SwiftUI
import WebRTC

struct CameraView: View {
    let controller: CameraController
    /// El enlace del QR de esta cámara.
    let link: URL
    @Environment(AppModel.self) private var model
    /// El QR sube solo en una hoja mientras no hay espectadores; se baja deslizando y desde el menú
    /// se vuelve a ver. Se aparta al conectarse alguien y vuelve si se van todos.
    @State private var showingQR = false
    @State private var dimmed = false
    @State private var lastTouch = Date()

    private static let dimAfter: TimeInterval = 10


    var body: some View {
        ZStack {
            CameraPreview(session: controller.capturer.captureSession)
                .ignoresSafeArea()

            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    statusPill
                    Pill(text: "Espectadores: \(controller.viewers)", color: Palette.foreground)
                    Spacer()
                    OptionsMenu {
                        ShareLink("Compartir enlace", item: link)
                        Button("Pegar enlace de otra cámara", systemImage: "doc.on.clipboard") { model.pasteLink() }
                        if model.house != nil {
                            Button("Volver a ver la cámara de antes", systemImage: "eye") { model.watchAgain() }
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
                        Label("\(playing.title) · Parar", systemImage: "music.note")
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(Palette.foreground)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(.black.opacity(0.55), in: Capsule())
                    }
                    .frame(maxWidth: .infinity)
                }
                HStack(spacing: 12) {
                    ActionButton(title: "Girar", symbol: "arrow.triangle.2.circlepath.camera") { controller.flip() }
                    ActionButton(title: "Noche", symbol: controller.nightRequested ? "moon.fill" : "moon",
                                 active: controller.nightRequested) {
                        controller.setNight(!controller.nightRequested)
                    }
                    ActionButton(title: "Emparejar", symbol: "qrcode", active: showingQR) {
                        if showingQR { showingQR = false } else { showQR() }
                    }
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
            // Atenuar a los 10 s sin tocar la pantalla.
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
        if controller.microphoneInterrupted { return "Una llamada u otra app tiene el micrófono: los espectadores no oyen nada." }
        if case let .stopped(reason) = controller.capture { return "\(reason.hasSuffix(".") ? String(reason.dropLast()) : reason). Sigue el sonido, sin imagen." }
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

/// El QR de esta cámara en una hoja que se desliza: el otro móvil lo escanea con esta app (o con la
/// cámara del iPhone) y pasa a mirar. A media altura, la cámara sigue a la vista y se puede tocar.
struct QRSheet: View {
    let link: URL

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                Text("Ver desde otro móvil").font(.headline).padding(.top, 20)
                QRCodeView(text: link.absoluteString)
                    .frame(width: 220, height: 220)
                Text("Abre esta app en el otro móvil y apunta a este código.")
                    .multilineTextAlignment(.center)
                Text("Quien lo escanee y esté en tu wifi puede ver y oír. Es una ayuda hecha en casa, no un dispositivo de seguridad certificado.")
                    .font(.caption)
                    .foregroundStyle(Palette.muted)
                    .multilineTextAlignment(.center)
            }
            .foregroundStyle(Palette.foreground)
            .padding(.horizontal, 24)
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
