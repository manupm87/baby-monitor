import BabyMonitorKit
import os
import SwiftUI
import WebRTC

struct ViewerView: View {
    let controller: ViewerController
    @Environment(AppModel.self) private var model
    /// In the background the picture carries on in the floating window, and the sound always carries on.
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var flash = false
    /// The lullaby picker, open above the row of buttons.
    @State private var showingLullabies = false
    @State private var confirmingForget = false
    @State private var showingLog = false

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if controller.videoTrack != nil {
                RemoteVideo(view: controller.pip.view)
                    .ignoresSafeArea()
                    .accessibilityElement()
                    .accessibilityLabel("Camera picture")
                    .accessibilityActions { videoActions }
            }
            // With no picture, the last frame stays frozen: don't let it look live.
            if case let .live(beat) = controller.status, !beat.video {
                Color.black.opacity(0.75).ignoresSafeArea()
                Image(systemName: "speaker.wave.2.fill")
                    .font(.system(size: 56))
                    .foregroundStyle(Palette.foreground.opacity(0.7))
                    .accessibilityHidden(true)
            }
            // The photo flash; with Reduce Motion, a checkmark instead.
            if reduceMotion {
                Image(systemName: "checkmark.circle.fill")
                    .font(.system(size: 64))
                    .foregroundStyle(Palette.foreground)
                    .opacity(flash ? 1 : 0)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            } else {
                Color.white
                    .ignoresSafeArea()
                    .opacity(flash ? 0.7 : 0)
                    .allowsHitTesting(false)
            }
            if case let .lost(loss) = controller.status {
                LostOverlay(
                    reason: ViewerController.text(for: loss),
                    sounding: controller.alarmSounding,
                    onSilence: controller.silenceAlarm
                )
            }
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .top, spacing: 8) {
                    PillRow {
                        statusPill
                        if case .live = controller.status {
                            SoundMeter(controller: controller)
                        }
                        if let camera = controller.camera, let level = camera.battery {
                            CameraBattery(level: level, charging: camera.charging == true, low: camera.batteryLow)
                        }
                        if case .live = controller.status {
                            Text("Local network only")
                                .font(.footnote)
                                .foregroundStyle(Palette.foreground.opacity(0.85))
                                .fixedSize(horizontal: false, vertical: true)
                                .padding(.horizontal, 8)
                                .padding(.vertical, 4)
                                .videoBacking(RoundedRectangle(cornerRadius: 8))
                        }
                    }
                    Spacer(minLength: 0)
                    OptionsMenu {
                        Picker(selection: sensitivity) {
                            ForEach(SoundSensitivity.allCases) { Text($0.title).tag($0) }
                        } label: {
                            Label("Sound Alerts", systemImage: "waveform")
                        }
                        .pickerStyle(.menu)
                        Button("Night Log", systemImage: "list.bullet.rectangle") { showingLog = true }
                        Divider()
                        Button("Use This Phone as a Camera", systemImage: "video") { model.useAsCamera() }
                        Button("Paste Link to Another Camera", systemImage: "doc.on.clipboard") { model.pasteLink() }
                        Button("Forget This Camera", systemImage: "xmark.circle", role: .destructive) { confirmingForget = true }
                    }
                }
                NoticeBanner()
                if controller.soundAlert != nil {
                    SoundBanner()
                        .transition(.opacity)
                }
                if let problem = controller.versionMismatch
                    ? Problem(text: String(localized: "The camera has a different version of the app. Update it on both devices."))
                    : controller.searchProblem
                {
                    ProblemView(problem: problem)
                }
                if let camera = controller.camera {
                    if camera.overheating {
                        ProblemView(problem: Problem(text: ViewerController.heatWarning),
                                    background: Palette.accent, foreground: Palette.onAccent)
                    }
                    if camera.batteryLow, let level = camera.battery {
                        ProblemView(problem: Problem(text: ViewerController.batteryWarning(level)),
                                    background: Palette.accent, foreground: Palette.onAccent)
                    }
                }
                if controller.notificationsDenied {
                    ProblemView(problem: Problem(
                        text: String(localized: "Notifications are off: you won’t be told if the signal is lost while the app is closed."),
                        opensSettings: true), settingsURL: UIApplication.openNotificationSettingsURLString)
                }
                if controller.volumeLow {
                    ProblemView(problem: Problem(text: String(localized: "Volume is low: you may not hear the alarm.")))
                }
                if case let .live(beat) = controller.status, !beat.video {
                    Text(CameraIssue.explanation(of: beat).map { String(localized: "Sound only, no picture. \($0)") } ?? String(localized: "Sound only, no picture."))
                        .font(.subheadline)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Palette.surface, in: RoundedRectangle(cornerRadius: 12))
                }
                Spacer()
                if case let .live(beat) = controller.status {
                    controls(beat)
                }
            }
            .padding()
            .animation(reduceMotion ? nil : .easeInOut(duration: 0.25), value: controller.soundAlert)
        }
        .sheet(isPresented: $showingLog) { NightLogView(controller: controller) }
        .onChange(of: controller.media.shots) {
            flash = true
            withAnimation(.easeOut(duration: reduceMotion ? 0.8 : 0.35)) { flash = false }
        }
        .onChange(of: statusAnnouncement) { _, text in
            Announcer.say(text)
        }
        .onChange(of: scenePhase) { _, phase in
            // No picture arrives in the background: the recording is saved, and there's no talking without seeing the button.
            if phase == .background {
                controller.media.stopVideo()
                controller.talk(false)
            }
            if phase == .active { controller.pip.appBecameActive() }
        }
        .confirmationDialog("Forget this camera?", isPresented: $confirmingForget, titleVisibility: .visible) {
            Button("Forget This Camera", role: .destructive) { model.unpair() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This phone stops watching it and becomes a camera. To watch it again, scan its QR code.")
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

    private var sensitivity: Binding<SoundSensitivity> {
        Binding { controller.soundSensitivity } set: { controller.soundSensitivity = $0 }
    }

    /// The controls, also as VoiceOver actions on the picture.
    @ViewBuilder private var videoActions: some View {
        if case let .live(beat) = controller.status {
            if beat.video {
                Button(beat.night ? String(localized: "Turn Off Night Mode") : String(localized: "Turn On Night Mode")) { controller.requestNight(!beat.night) }
                Button("Take Photo") { controller.media.takePhoto() }
            }
            if beat.video || controller.media.recordingSince != nil {
                Button(controller.media.recordingSince == nil ? String(localized: "Record Video") : String(localized: "Stop Recording")) { controller.media.toggleVideo() }
            }
            if controller.canTalk {
                Button(controller.talking ? String(localized: "Stop Talking") : String(localized: "Talk")) { controller.talk(!controller.talking) }
            }
        }
    }

    private func controls(_ beat: Beat) -> some View {
        let needsPicture: String? = beat.video ? nil : String(localized: "Needs the picture")
        return VStack(spacing: 12) {
            if showingLullabies {
                LullabyPicker(playing: controller.lullaby) { controller.playLullaby($0) }
                    .videoBacking(RoundedRectangle(cornerRadius: 22))
                    .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
            } else if let line = controlsLine {
                HStack(spacing: 10) {
                    Text(line)
                        .font(.footnote.weight(.medium))
                        .fixedSize(horizontal: false, vertical: true)
                    if controller.toast.text != nil, controller.toast.opensSettings {
                        Button("Open Settings") { AppSettings.open() }
                            .font(.footnote.weight(.semibold))
                            .frame(minHeight: 44)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .videoBacking(RoundedRectangle(cornerRadius: 16))
                .transition(.opacity)
            }
            HStack(alignment: .top, spacing: 0) {
                RoundControl(title: String(localized: "Night"), symbol: beat.night ? "moon.fill" : "moon", active: beat.night,
                             label: String(localized: "Night Mode"),
                             value: beat.night ? String(localized: "On") : String(localized: "Off"),
                             hint: needsPicture) {
                    controller.requestNight(!beat.night)
                }
                .disabled(!beat.video)
                RoundControl(title: String(localized: "Lullaby"), symbol: "music.note", active: controller.lullaby != nil || showingLullabies,
                             value: controller.lullaby?.localizedTitle ?? String(localized: "Off")) {
                    withAnimation(reduceMotion ? nil : .snappy) { showingLullabies.toggle() }
                }
                TalkButton(talking: controller.talking) { controller.talk($0) }
                    .disabled(!controller.canTalk)
                RoundControl(title: String(localized: "Photo"), symbol: "camera",
                             label: String(localized: "Take Photo"), hint: needsPicture) { controller.media.takePhoto() }
                    .disabled(!beat.video)
                videoControl(hint: controller.media.recordingSince == nil ? needsPicture : nil)
                    .disabled(!beat.video && controller.media.recordingSince == nil)
            }
        }
        .frame(maxWidth: .infinity)
        .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        .animation(.easeInOut(duration: 0.2), value: controlsLine)
    }

    /// A line above the buttons: a notice, or what's playing on the camera.
    private var controlsLine: String? {
        if let text = controller.toast.text { return text }
        if controller.nightUnsupported { return String(localized: "The camera doesn’t support night mode") }
        if let lullaby = controller.lullaby { return String(localized: "♪ \(lullaby.localizedTitle) is playing on the camera") }
        return nil
    }

    private func videoControl(hint: String?) -> some View {
        TimelineView(.periodic(from: .now, by: 1)) { context in
            let since = controller.media.recordingSince
            let elapsed = since.map { Self.elapsed(context.date.timeIntervalSince($0)) }
            RoundControl(
                title: elapsed ?? String(localized: "Video"),
                symbol: since == nil ? "record.circle" : "stop.fill",
                active: since != nil,
                tint: Palette.alert,
                label: since == nil ? String(localized: "Record Video") : String(localized: "Stop Recording"),
                value: elapsed,
                hint: hint
            ) { controller.media.toggleVideo() }
        }
    }

    private static func elapsed(_ seconds: TimeInterval) -> String {
        let total = max(0, Int(seconds))
        return String(format: "%d:%02d", total / 60, total % 60)
    }

    /// What VoiceOver says when the status changes.
    private var statusAnnouncement: String {
        switch controller.status {
        case .searching: String(localized: "Looking for the camera")
        case let .live(beat): beat.video ? String(localized: "Live") : String(localized: "Sound only")
        case let .lost(loss): String(localized: "No signal: \(ViewerController.text(for: loss))")
        }
    }

    @ViewBuilder private var statusPill: some View {
        switch controller.status {
        case .searching: Pill(text: String(localized: "Looking for the camera…"), color: Palette.muted, busy: true)
        case let .live(beat):
            if beat.video {
                Pill(text: String(localized: "Live"), color: Palette.ok)
            } else {
                Pill(text: String(localized: "Sound only"), color: Palette.accent)
            }
        case .lost: Pill(text: String(localized: "No signal"), color: Palette.alert)
        }
    }
}

/// The camera's battery, small, next to the status: a symbol with its level and the percentage. Amber
/// when it's low and not charging (the banner below says so too).
struct CameraBattery: View {
    let level: Int
    let charging: Bool
    let low: Bool

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: symbol)
                .accessibilityHidden(true)
            Text(ViewerController.percent(level))
                .monospacedDigit()
        }
        .font(.footnote.weight(.medium))
        .foregroundStyle(low ? Palette.accent : Palette.foreground.opacity(0.85))
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .videoBacking(RoundedRectangle(cornerRadius: 8))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(charging
            ? String(localized: "Camera battery \(ViewerController.percent(level)), charging")
            : String(localized: "Camera battery \(ViewerController.percent(level))"))
    }

    private var symbol: String {
        if charging { return "battery.100.bolt" }
        return switch level {
        case ..<13: "battery.0"
        case ..<38: "battery.25"
        case ..<63: "battery.50"
        case ..<88: "battery.75"
        default: "battery.100"
        }
    }
}

struct LostOverlay: View {
    let reason: String
    let sounding: Bool
    let onSilence: () -> Void
    @AccessibilityFocusState private var silenceFocused: Bool

    var body: some View {
        ZStack {
            Palette.alert.ignoresSafeArea()
            // Centered; scrolls only if it doesn't fit (large text sizes).
            ViewThatFits(in: .vertical) {
                content
                ScrollView { content }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(.isModal)
        .onAppear { focusSilence() }
        .onChange(of: sounding) { focusSilence() }
    }

    private var content: some View {
        VStack(spacing: 12) {
            Image(systemName: "exclamationmark.triangle.fill").font(.system(size: 48))
                .accessibilityHidden(true)
            Text("No signal").font(.largeTitle.weight(.semibold))
                .accessibilityAddTraits(.isHeader)
            Text(reason)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            if sounding {
                Button(action: onSilence) {
                    Label("Silence Alarm", systemImage: "bell.slash.fill")
                        .font(.headline)
                        .padding(.horizontal, 20)
                        .padding(.vertical, 12)
                        .frame(minHeight: 44)
                        .background(.black.opacity(0.3), in: Capsule())
                }
                .accessibilityFocused($silenceFocused)
                .padding(.top, 12)
            }
        }
        .foregroundStyle(.white)
        .padding(32)
        .frame(maxWidth: .infinity)
    }

    /// VoiceOver goes straight to "Silence Alarm" (after the overlay has appeared).
    private func focusSilence() {
        guard sounding else { return }
        Task {
            try? await Task.sleep(for: .milliseconds(400))
            silenceFocused = true
        }
    }
}

/// The video coming from the camera: `ViewerPiP`'s view, which is also the floating window.
struct RemoteVideo: UIViewRepresentable {
    let view: SampleView

    func makeUIView(context: Context) -> VideoStage {
        VideoStage(video: view)
    }

    func updateUIView(_ stage: VideoStage, context: Context) {}
}

/// The whole screen, black, with the picture where `VideoFit` puts it: covering the screen when
/// both phones are held the same way, and whole, with bars, when one is upright and the other sideways.
final class VideoStage: UIView {
    private let video: SampleView

    init(video: SampleView) {
        self.video = video
        super.init(frame: .zero)
        backgroundColor = .black
        clipsToBounds = true
        video.removeFromSuperview()
        addSubview(video)
        video.onVideoSize = { [weak self] in self?.setNeedsLayout() }
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func layoutSubviews() {
        super.layoutSubviews()
        // Only while it's ours: the view moves to the next stage when the screen is rebuilt.
        guard video.superview === self else { return }
        video.frame = VideoFit.frame(video: video.videoSize, in: bounds)
    }
}
