import BabyMonitorKit
import SwiftUI

@main
struct BabyMonitorApp: App {
    @State private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .preferredColorScheme(.dark)
                .tint(Palette.accent)
                .onOpenURL { model.open($0) }
        }
    }
}

enum Screen {
    /// The first launch: what the app is, how it works, and what iOS is about to ask.
    case welcome
    case camera, viewer
}

/// App state. There is no home screen: the first launch explains the app once (the welcome) and starts
/// the camera; after that the app opens in the last mode used. A camera with no viewers that sees another
/// camera's QR code switches to watching it.
@Observable @MainActor
final class AppModel {
    /// This device's QR key as a camera. Replaced by "New QR Code…", which disconnects every viewer.
    private(set) var cameraKey: HouseKey
    /// The key of the camera this device watches as a viewer.
    private(set) var house: HouseKey?
    private(set) var screen: Screen
    private(set) var camera: CameraController?
    private(set) var viewer: ViewerController?
    /// A short notice at the top (an invalid link, an empty clipboard…).
    private(set) var notice: String?
    /// A link awaiting confirmation: it would switch cameras or leave this camera's viewers without one.
    var pendingKey: HouseKey?

    private static let modeKey = "bm.mode"
    /// The welcome has been seen (or this install predates it).
    private static let welcomedKey = "bm.welcomed"
    private var noticeTask: Task<Void, Never>?

    /// This device's identifier, the same on every connection.
    let deviceID: String = {
        let key = "bm.device"
        if let id = UserDefaults.standard.string(forKey: key) { return id }
        let id = UUID().uuidString
        UserDefaults.standard.set(id, forKey: key)
        return id
    }()

    init() {
        let defaults = UserDefaults.standard
        let watched = Keychain.loadHouseKey(.watched)
        house = watched
        if defaults.object(forKey: Self.welcomedKey) == nil {
            // Installs from before the welcome already have a key or a mode: they've chosen. Checked
            // before the camera key below is created, and only once, so quitting mid-welcome doesn't skip it.
            let existing = Keychain.loadHouseKey(.camera) != nil || watched != nil || defaults.string(forKey: Self.modeKey) != nil
            defaults.set(existing, forKey: Self.welcomedKey)
        }
        if let key = Keychain.loadHouseKey(.camera) {
            cameraKey = key
        } else {
            // There used to be a single key: if this phone was already a camera, it keeps its QR code.
            let key = UserDefaults.standard.string(forKey: Self.modeKey) == nil ? watched ?? .random() : .random()
            Keychain.saveHouseKey(key, .camera)
            cameraKey = key
        }
        screen = if !defaults.bool(forKey: Self.welcomedKey) {
            .welcome
        } else if defaults.string(forKey: Self.modeKey) == "viewer" && watched != nil {
            .viewer
        } else {
            .camera
        }
        start()
    }

    /// A `babymonitor://` pairing link: from the system Camera app, from a message, or pasted.
    func open(_ url: URL) {
        open(text: url.absoluteString)
    }

    func open(text: String) {
        guard let key = PairingLink.key(from: text) else {
            show(String(localized: "That link isn’t from a Nana camera."))
            return
        }
        open(key: key)
    }

    /// A key from a link or from a QR code: it switches straight away, or asks first if this phone has
    /// viewers or already watches another camera.
    func open(key: HouseKey) {
        guard key != cameraKey else {
            show(String(localized: "That’s this phone’s own QR code."))
            return
        }
        switch screen {
        case .camera where (camera?.viewers ?? 0) > 0:
            pendingKey = key
        case .viewer where house != nil && house != key:
            pendingKey = key
        default:
            watch(key)
        }
    }

    func pasteLink() {
        guard let text = UIPasteboard.general.string else {
            show(String(localized: "There’s no link on the clipboard."))
            return
        }
        open(text: text)
    }

    func confirmPendingKey() {
        guard let key = pendingKey else { return }
        pendingKey = nil
        watch(key)
    }

    /// Watch the camera with that key: this device becomes a viewer.
    func watch(_ key: HouseKey) {
        Keychain.saveHouseKey(key, .watched)
        house = key
        switchTo(.viewer)
    }

    /// Watch the last paired camera again (without scanning again).
    func watchAgain() {
        guard house != nil else { return }
        if (camera?.viewers ?? 0) > 0, let house {
            pendingKey = house
            return
        }
        switchTo(.viewer)
    }

    func useAsCamera() {
        switchTo(.camera)
    }

    /// A new QR code for this camera: the old one stops working. Every viewer is disconnected (the
    /// camera restarts and advertises under the new key) and has to scan the new code.
    func renewCameraKey() {
        let key = HouseKey.random()
        Keychain.saveHouseKey(key, .camera)
        cameraKey = key
        if screen == .camera { switchTo(.camera) }
        show(String(localized: "This camera has a new QR code. Scan it on each phone that should watch."))
    }

    /// Forgets the watched camera and goes back to being a camera.
    func unpair() {
        Keychain.deleteHouseKey(.watched)
        house = nil
        switchTo(.camera)
    }

    private func switchTo(_ screen: Screen) {
        camera?.stop()
        viewer?.stop()
        camera = nil
        viewer = nil
        self.screen = screen
        if screen != .welcome { UserDefaults.standard.set(true, forKey: Self.welcomedKey) }
        UserDefaults.standard.set(screen == .viewer ? "viewer" : "camera", forKey: Self.modeKey)
        start()
    }

    private func start() {
        switch screen {
        case .welcome:
            break
        case .viewer:
            guard let house else { return switchTo(.camera) }
            viewer = ViewerController(house: house, deviceID: deviceID)
        case .camera:
            let camera = CameraController(house: cameraKey, deviceID: deviceID)
            camera.onScannedKey = { [weak self] key in
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                self?.open(key: key)
            }
            self.camera = camera
        }
    }

    func show(_ text: String) {
        notice = text
        Announcer.say(text)
        noticeTask?.cancel()
        noticeTask = Task { [weak self] in
            try? await Task.sleep(for: Announcer.duration(4))
            guard !Task.isCancelled else { return }
            self?.notice = nil
        }
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        ZStack(alignment: .top) {
            Palette.background.ignoresSafeArea()
            if model.screen == .welcome {
                WelcomeView()
            } else if model.screen == .camera, let camera = model.camera {
                CameraView(controller: camera, link: PairingLink.url(for: model.cameraKey))
                    .id(ObjectIdentifier(camera))
            } else if let viewer = model.viewer {
                ViewerView(controller: viewer)
                    .id(ObjectIdentifier(viewer))
            }
        }
        .animation(.default, value: model.notice)
        .alert(model.screen == .camera ? "Stop being a camera?" : "Switch cameras?", isPresented: Binding(
            get: { model.pendingKey != nil },
            set: { if !$0 { model.pendingKey = nil } }
        )) {
            Button(model.screen == .camera ? "Watch the Other Camera" : "Switch", role: .destructive) { model.confirmPendingKey() }
            Button("Cancel", role: .cancel) { model.pendingKey = nil }
        } message: {
            Text(model.screen == .camera
                 ? "This phone has viewers connected. If you switch to watching the other camera, they’ll lose video and sound."
                 : "This link is for a different camera. If you switch, this device stops watching the current camera.")
        }
    }
}

/// A short notice from the app (an invalid link, an empty clipboard…), under the pills of either screen.
struct NoticeBanner: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if let notice = model.notice {
            Text(notice)
                .font(.subheadline)
                .foregroundStyle(Palette.foreground)
                .fixedSize(horizontal: false, vertical: true)
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Palette.surface, in: RoundedRectangle(cornerRadius: 12))
                .transition(.opacity)
        }
    }
}

/// The low-key menu at the top right: switch modes, paste a link…
struct OptionsMenu<Content: View>: View {
    @ViewBuilder let content: Content
    @State private var showsAbout = false

    var body: some View {
        Menu {
            content
            Divider()
            Button("About", systemImage: "info.circle") { showsAbout = true }
        } label: {
            Image(systemName: "ellipsis")
                .font(.headline)
                .foregroundStyle(Palette.foreground)
                .frame(width: 44, height: 44)
                .videoBacking(Circle())
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        }
        .accessibilityLabel("Options")
        .accessibilityShowsLargeContentViewer {
            Image(systemName: "ellipsis")
            Text("Options")
        }
        .sheet(isPresented: $showsAbout) { AboutView() }
    }
}

enum Palette {
    static let background = Color(red: 0x16 / 255, green: 0x13 / 255, blue: 0x1d / 255)
    static let surface = Color(red: 0x22 / 255, green: 0x1d / 255, blue: 0x2b / 255)
    static let foreground = Color(red: 0xf6 / 255, green: 0xee / 255, blue: 0xe2 / 255)
    static let muted = Color(red: 0xa9 / 255, green: 0xa0 / 255, blue: 0xb3 / 255)
    static let accent = Color(red: 0xf4 / 255, green: 0xb5 / 255, blue: 0x6a / 255)
    static let ok = Color(red: 0x9a / 255, green: 0xd7 / 255, blue: 0xae / 255)
    static let alert = Color(red: 0xd9 / 255, green: 0x3a / 255, blue: 0x40 / 255)
    /// Text on top of the accent color.
    static let onAccent = Color(red: 0x2b / 255, green: 0x1a / 255, blue: 0x04 / 255)
}
