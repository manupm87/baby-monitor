import BabyMonitorKit
import os
import SwiftUI
import WebRTC

struct ViewerView: View {
    let controller: ViewerController
    @Environment(AppModel.self) private var model
    /// In the background the picture carries on in the floating window, and the sound always carries on.
    @Environment(\.scenePhase) private var scenePhase
    @State private var flash = false
    /// The lullaby picker, open above the row of buttons.
    @State private var showingLullabies = false

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if controller.videoTrack != nil {
                RemoteVideo(view: controller.pip.view)
                    .ignoresSafeArea()
            }
            // With no picture, the last frame stays frozen: don't let it look live.
            if case let .live(beat) = controller.status, !beat.video {
                Color.black.opacity(0.75).ignoresSafeArea()
                Image(systemName: "speaker.wave.2.fill")
                    .font(.system(size: 56))
                    .foregroundStyle(Palette.foreground.opacity(0.7))
            }
            // The photo flash.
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
                        Pill(text: String(localized: "Local network only"), color: Palette.ok)
                    }
                    Spacer()
                    OptionsMenu {
                        Button("Use This Phone as a Camera", systemImage: "video") { model.useAsCamera() }
                        Button("Paste Link to Another Camera", systemImage: "doc.on.clipboard") { model.pasteLink() }
                        Button("Forget This Camera", systemImage: "xmark.circle", role: .destructive) { model.unpair() }
                    }
                }
                if let problem = controller.versionMismatch
                    ? String(localized: "The camera has a different version of the app. Update it on both devices.")
                    : controller.searchProblem
                {
                    Text(problem)
                        .font(.subheadline)
                        .padding(10)
                        .background(Palette.surface.opacity(0.9), in: RoundedRectangle(cornerRadius: 12))
                }
                if case let .live(beat) = controller.status, !beat.video {
                    Text(beat.reason.map { String(localized: "Sound only: \($0.lowercased()).") } ?? String(localized: "Sound only, no picture."))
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
            // No picture arrives in the background: the recording is saved, and there's no talking without seeing the button.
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
                RoundControl(title: String(localized: "Night"), symbol: beat.night ? "moon.fill" : "moon", active: beat.night) {
                    controller.requestNight(!beat.night)
                }
                .disabled(!beat.video)
                RoundControl(title: String(localized: "Lullaby"), symbol: "music.note", active: controller.lullaby != nil || showingLullabies) {
                    withAnimation(.snappy) { showingLullabies.toggle() }
                }
                TalkButton(talking: controller.talking) { controller.talk($0) }
                    .disabled(!controller.canTalk)
                RoundControl(title: String(localized: "Photo"), symbol: "camera") { controller.media.takePhoto() }
                    .disabled(!beat.video)
                videoControl
                    .disabled(!beat.video && controller.media.recordingSince == nil)
            }
        }
        .frame(maxWidth: .infinity)
        .animation(.easeInOut(duration: 0.2), value: controlsLine)
    }

    /// A line above the buttons: a notice, or what's playing on the camera.
    private var controlsLine: String? {
        if let text = controller.toast.text { return text }
        if controller.nightUnsupported { return String(localized: "The camera doesn’t support night mode") }
        if let lullaby = controller.lullaby { return String(localized: "♪ \(lullaby.localizedTitle) is playing on the camera") }
        return nil
    }

    private var videoControl: some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let since = controller.media.recordingSince
            RoundControl(
                title: since.map { Self.elapsed(context.date.timeIntervalSince($0)) } ?? String(localized: "Video"),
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
        case .searching: Pill(text: String(localized: "Looking for the camera…"), color: Palette.muted)
        case .live: Pill(text: String(localized: "Live"), color: Palette.ok)
        case .lost: Pill(text: String(localized: "No signal"), color: Palette.alert)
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
                Text("No signal").font(.system(.largeTitle, design: .serif).weight(.semibold))
                Text(reason).multilineTextAlignment(.center)
                if sounding {
                    Button(action: onSilence) {
                        Label("Silence Alarm", systemImage: "bell.slash.fill")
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

/// The video coming from the camera: `ViewerPiP`'s view, which is also the floating window.
struct RemoteVideo: UIViewRepresentable {
    let view: SampleView

    func makeUIView(context: Context) -> UIView {
        let container = UIView()
        container.clipsToBounds = true
        view.removeFromSuperview()
        view.frame = container.bounds
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        container.addSubview(view)
        return container
    }

    func updateUIView(_ container: UIView, context: Context) {}
}
