import BabyMonitorKit
import os
import SwiftUI
import WebRTC

struct ViewerView: View {
    let controller: ViewerController
    @Environment(AppModel.self) private var model
    /// En segundo plano no se pinta el vídeo (el sonido sigue): iOS no deja usar la GPU entonces.
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if scenePhase != .background, let track = controller.videoTrack {
                RemoteVideo(track: track).ignoresSafeArea()
            }
            // Sin imagen, el último fotograma se queda congelado: que no parezca en directo.
            if case let .live(beat) = controller.status, !beat.video {
                Color.black.opacity(0.75).ignoresSafeArea()
                Image(systemName: "speaker.wave.2.fill")
                    .font(.system(size: 56))
                    .foregroundStyle(Palette.foreground.opacity(0.7))
            }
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
                if case let .live(beat) = controller.status, beat.video {
                    nightControls(beat)
                }
            }
            .padding()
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

    private func nightControls(_ beat: Beat) -> some View {
        VStack(spacing: 6) {
            ActionButton(title: "Noche", symbol: beat.night ? "moon.fill" : "moon", active: beat.night) {
                controller.requestNight(!beat.night)
            }
            Text(controller.nightUnsupported ? "La cámara no admite el modo noche."
                 : beat.night ? "Modo noche: activado" : "Modo noche: desactivado")
                .font(.footnote)
                .foregroundStyle(Palette.foreground.opacity(0.8))
        }
        .frame(maxWidth: .infinity)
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

/// El vídeo que llega de la cámara.
struct RemoteVideo: UIViewRepresentable {
    let track: RTCVideoTrack

    func makeUIView(context: Context) -> RTCMTLVideoView {
        let view = RTCMTLVideoView()
        view.delegate = context.coordinator
        view.videoContentMode = .scaleAspectFill  // toda la pantalla, sin franjas
        view.clipsToBounds = true
        track.add(view)
        context.coordinator.track = track
        return view
    }

    func updateUIView(_ view: RTCMTLVideoView, context: Context) {
        guard context.coordinator.track !== track else { return }
        context.coordinator.track?.remove(view)
        track.add(view)
        context.coordinator.track = track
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
