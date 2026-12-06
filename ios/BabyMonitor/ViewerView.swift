import BabyMonitorKit
import os
import SwiftUI
import WebRTC

struct ViewerView: View {
    let controller: ViewerController
    @Environment(AppModel.self) private var model
    /// En segundo plano la vista de vídeo no pinta (iOS no deja usar la GPU entonces): la imagen
    /// sigue en la ventana flotante, y el sonido sigue siempre.
    @Environment(\.scenePhase) private var scenePhase
    @State private var flash = false
    /// El selector de nanas, abierto sobre la fila de botones.
    @State private var showingLullabies = false

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let track = controller.videoTrack {
                RemoteVideo(track: track, active: scenePhase != .background) { controller.pip.setSource($0) }
                    .ignoresSafeArea()
            }
            // Sin imagen, el último fotograma se queda congelado: que no parezca en directo.
            if case let .live(beat) = controller.status, !beat.video {
                Color.black.opacity(0.75).ignoresSafeArea()
                Image(systemName: "speaker.wave.2.fill")
                    .font(.system(size: 56))
                    .foregroundStyle(Palette.foreground.opacity(0.7))
            }
            // El destello de la foto.
            Color.white
                .ignoresSafeArea()
                .opacity(flash ? 0.7 : 0)
                .allowsHitTesting(false)
            if case let .lost(loss) = controller.status {
                LostOverlay(
                    reason: ViewerController.text(for: loss),
                    sounding: controller.alarmSounding,
                    onSilence: controller.silenceAlarm
                )
            }
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    statusPill
                    if case .live = controller.status {
                        Pill(text: "Solo red local", color: Palette.ok)
                    }
                    Spacer()
                    OptionsMenu {
                        Button("Usar este móvil como cámara", systemImage: "video") { model.useAsCamera() }
                        Button("Pegar enlace de otra cámara", systemImage: "doc.on.clipboard") { model.pasteLink() }
                        Button("Olvidar esta cámara", systemImage: "xmark.circle", role: .destructive) { model.unpair() }
                    }
                }
                if let problem = controller.versionMismatch
                    ? "La cámara tiene otra versión de la app. Actualízala en los dos dispositivos."
                    : controller.searchProblem
                {
                    Text(problem)
                        .font(.subheadline)
                        .padding(10)
                        .background(Palette.surface.opacity(0.9), in: RoundedRectangle(cornerRadius: 12))
                }
                if case let .live(beat) = controller.status, !beat.video {
                    Text(beat.reason.map { "Solo sonido: \($0.lowercased())." } ?? "Solo sonido, sin imagen.")
                        .font(.subheadline)
                        .padding(10)
                        .background(Palette.surface.opacity(0.9), in: RoundedRectangle(cornerRadius: 12))
                }
                Spacer()
                if case let .live(beat) = controller.status {
                    controls(beat)
                }
            }
            .padding()
        }
        .onChange(of: controller.media.shots) {
            flash = true
            withAnimation(.easeOut(duration: 0.35)) { flash = false }
        }
        .onChange(of: scenePhase) { _, phase in
            // En segundo plano no llega imagen: lo grabado se guarda, y no se habla sin ver el botón.
            if phase == .background {
                controller.media.stopVideo()
                controller.talk(false)
            }
            if phase == .active { controller.pip.appBecameActive() }
        }
        .onAppear {
            UIApplication.shared.isIdleTimerDisabled = true
            controller.start()
        }
        .onDisappear {
            controller.stop()
            UIApplication.shared.isIdleTimerDisabled = false
        }
    }

    private func controls(_ beat: Beat) -> some View {
        VStack(spacing: 12) {
            if showingLullabies {
                LullabyPicker(playing: controller.lullaby) { controller.playLullaby($0) }
                    .background(.black.opacity(0.55), in: RoundedRectangle(cornerRadius: 22))
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            } else if let line = controlsLine {
                Text(line)
                    .font(.footnote.weight(.medium))
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(.black.opacity(0.55), in: Capsule())
                    .transition(.opacity)
            }
            HStack(alignment: .top, spacing: 0) {
                RoundControl(title: "Noche", symbol: beat.night ? "moon.fill" : "moon", active: beat.night) {
                    controller.requestNight(!beat.night)
                }
                .disabled(!beat.video)
                RoundControl(title: "Nana", symbol: "music.note", active: controller.lullaby != nil || showingLullabies) {
                    withAnimation(.snappy) { showingLullabies.toggle() }
                }
                TalkButton(talking: controller.talking) { controller.talk($0) }
                    .disabled(!controller.canTalk)
                RoundControl(title: "Foto", symbol: "camera") { controller.media.takePhoto() }
                    .disabled(!beat.video)
                videoControl
                    .disabled(!beat.video && controller.media.recordingSince == nil)
            }
        }
        .frame(maxWidth: .infinity)
        .animation(.easeInOut(duration: 0.2), value: controlsLine)
    }

    /// Una línea sobre los botones: un aviso, o lo que suena en la cámara.
    private var controlsLine: String? {
        if let text = controller.toast.text { return text }
        if controller.nightUnsupported { return "La cámara no admite el modo noche" }
        if let lullaby = controller.lullaby { return "♪ \(lullaby.title) suena en la cámara" }
        return nil
    }

    private var videoControl: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let since = controller.media.recordingSince
            RoundControl(
                title: since.map { Self.elapsed(context.date.timeIntervalSince($0)) } ?? "Vídeo",
                symbol: since == nil ? "record.circle" : "stop.fill",
                active: since != nil,
                tint: Palette.alert
            ) { controller.media.toggleVideo() }
        }
    }

    private static func elapsed(_ seconds: TimeInterval) -> String {
        let total = max(0, Int(seconds))
        return String(format: "%d:%02d", total / 60, total % 60)
    }

    @ViewBuilder private var statusPill: some View {
        switch controller.status {
        case .searching: Pill(text: "Buscando la cámara…", color: Palette.muted)
        case .live: Pill(text: "En directo", color: Palette.ok)
        case .lost: Pill(text: "Sin señal", color: Palette.alert)
        }
    }
}

struct LostOverlay: View {
    let reason: String
    let sounding: Bool
    let onSilence: () -> Void

    var body: some View {
        ZStack {
            Palette.alert.opacity(0.82).ignoresSafeArea()
            VStack(spacing: 12) {
                Image(systemName: "exclamationmark.triangle.fill").font(.system(size: 48))
                Text("Sin señal").font(.system(.largeTitle, design: .serif).weight(.semibold))
                Text(reason).multilineTextAlignment(.center)
                if sounding {
                    Button(action: onSilence) {
                        Label("Silenciar alarma", systemImage: "bell.slash.fill")
                            .font(.headline)
                            .padding(.horizontal, 20)
                            .padding(.vertical, 12)
                            .background(.white.opacity(0.2), in: Capsule())
                    }
                    .padding(.top, 12)
                }
            }
            .foregroundStyle(.white)
            .padding(32)
        }
    }
}

/// El vídeo que llega de la cámara. Sin pintar mientras la app no está activa (`active`); de esta
/// vista sale la ventana flotante (`onView`).
struct RemoteVideo: UIViewRepresentable {
    let track: RTCVideoTrack
    let active: Bool
    let onView: (UIView) -> Void

    func makeUIView(context: Context) -> RTCMTLVideoView {
        let view = RTCMTLVideoView()
        view.delegate = context.coordinator
        view.videoContentMode = .scaleAspectFill  // toda la pantalla, sin franjas
        view.clipsToBounds = true
        onView(view)
        return view
    }

    func updateUIView(_ view: RTCMTLVideoView, context: Context) {
        let wanted = active ? track : nil
        guard context.coordinator.track !== wanted else { return }
        context.coordinator.track?.remove(view)
        wanted?.add(view)
        context.coordinator.track = wanted
    }

    static func dismantleUIView(_ view: RTCMTLVideoView, coordinator: Coordinator) {
        coordinator.track?.remove(view)
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator: NSObject, RTCVideoViewDelegate {
        var track: RTCVideoTrack?

        func videoView(_ videoView: RTCVideoRenderer, didChangeVideoSize size: CGSize) {
            RemoteVideo.log.info("Tamaño del vídeo: \(Int(size.width), privacy: .public)×\(Int(size.height), privacy: .public)")
        }
    }

    static let log = Logger(subsystem: "com.manupm87.babymonitor", category: "video")
}
