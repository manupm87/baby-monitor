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
    case camera, viewer
}

/// Estado de la app. Sin pantalla de inicio: abre en el último modo usado, y la primera vez en cámara
/// con su QR a la vista. Una cámara sin espectadores que ve el QR de otra cámara pasa a mirarla.
@Observable @MainActor
final class AppModel {
    /// La clave del QR de este dispositivo como cámara.
    let cameraKey: HouseKey
    /// La clave de la cámara que mira como espectador.
    private(set) var house: HouseKey?
    private(set) var screen: Screen
    private(set) var camera: CameraController?
    private(set) var viewer: ViewerController?
    /// Un aviso breve arriba (un enlace que no vale, el portapapeles vacío…).
    private(set) var notice: String?
    /// Un enlace que espera confirmación: cambiaría de cámara o dejaría sin cámara a sus espectadores.
    var pendingKey: HouseKey?

    private static let modeKey = "bm.modo"
    private var noticeTask: Task<Void, Never>?

    /// Identificador de este dispositivo, el mismo en cada conexión.
    let deviceID: String = {
        let key = "bm.dispositivo"
        if let id = UserDefaults.standard.string(forKey: key) { return id }
        let id = UUID().uuidString
        UserDefaults.standard.set(id, forKey: key)
        return id
    }()

    init() {
        let watched = Keychain.loadHouseKey(.watched)
        house = watched
        if let key = Keychain.loadHouseKey(.camera) {
            cameraKey = key
        } else {
            // Hasta ahora había una sola clave: si este móvil ya era cámara, conserva su QR.
            let key = UserDefaults.standard.string(forKey: Self.modeKey) == nil ? watched ?? .random() : .random()
            Keychain.saveHouseKey(key, .camera)
            cameraKey = key
        }
        screen = UserDefaults.standard.string(forKey: Self.modeKey) == "espectador" && watched != nil ? .viewer : .camera
        start()
    }

    /// Un enlace `babymonitor://casa#…`: de la cámara del sistema, de un mensaje o pegado.
    func open(_ url: URL) {
        open(text: url.absoluteString)
    }

    func open(text: String) {
        guard let key = PairingLink.key(from: text) else {
            show("Ese enlace no es de una cámara del monitor.")
            return
        }
        guard key != cameraKey else {
            show("Ese es el QR de este mismo móvil.")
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
            show("No hay ningún enlace copiado.")
            return
        }
        open(text: text)
    }

    func confirmPendingKey() {
        guard let key = pendingKey else { return }
        pendingKey = nil
        watch(key)
    }

    /// Mirar la cámara de esa clave: este dispositivo pasa a espectador.
    func watch(_ key: HouseKey) {
        Keychain.saveHouseKey(key, .watched)
        house = key
        switchTo(.viewer)
    }

    /// Volver a mirar la última cámara vinculada (sin escanear de nuevo).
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

    /// Olvida la cámara que mira y vuelve a ser cámara.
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
        UserDefaults.standard.set(screen == .viewer ? "espectador" : "camara", forKey: Self.modeKey)
        start()
    }

    private func start() {
        switch screen {
        case .viewer:
            guard let house else { return switchTo(.camera) }
            viewer = ViewerController(house: house, deviceID: deviceID)
        case .camera:
            let camera = CameraController(house: cameraKey, deviceID: deviceID)
            camera.onScannedKey = { [weak self] key in
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                self?.watch(key)
            }
            self.camera = camera
        }
    }

    private func show(_ text: String) {
        notice = text
        noticeTask?.cancel()
        noticeTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(4))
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
            if model.screen == .camera, let camera = model.camera {
                CameraView(controller: camera, link: PairingLink.url(for: model.cameraKey))
                    .id(ObjectIdentifier(camera))
            } else if let viewer = model.viewer {
                ViewerView(controller: viewer)
                    .id(ObjectIdentifier(viewer))
            }
            if let notice = model.notice {
                Text(notice)
                    .font(.subheadline)
                    .padding(12)
                    .background(Palette.surface, in: RoundedRectangle(cornerRadius: 12))
                    .padding(.top, 70)
                    .transition(.opacity)
            }
        }
        .animation(.default, value: model.notice)
        .alert(model.screen == .camera ? "¿Dejar de ser cámara?" : "¿Cambiar de cámara?", isPresented: Binding(
            get: { model.pendingKey != nil },
            set: { if !$0 { model.pendingKey = nil } }
        )) {
            Button(model.screen == .camera ? "Ver la otra cámara" : "Cambiar", role: .destructive) { model.confirmPendingKey() }
            Button("Cancelar", role: .cancel) { model.pendingKey = nil }
        } message: {
            Text(model.screen == .camera
                 ? "Este móvil tiene espectadores conectados. Si pasas a ver la otra cámara, se quedan sin imagen ni sonido."
                 : "Este enlace es de otra cámara. Si cambias, este dispositivo deja de ver la cámara de ahora.")
        }
    }
}

/// El menú discreto de arriba a la derecha: cambiar de modo, pegar un enlace…
struct OptionsMenu<Content: View>: View {
    @ViewBuilder let content: Content
    @State private var showsAbout = false

    var body: some View {
        Menu {
            content
            Divider()
            Button("Acerca de", systemImage: "info.circle") { showsAbout = true }
        } label: {
            Image(systemName: "ellipsis")
                .font(.headline)
                .foregroundStyle(Palette.foreground)
                .frame(width: 40, height: 40)
                .background(.black.opacity(0.55), in: Circle())
        }
        .accessibilityLabel("Opciones")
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
    /// El texto sobre el color de acento.
    static let onAccent = Color(red: 0x2b / 255, green: 0x1a / 255, blue: 0x04 / 255)
}
