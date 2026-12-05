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
    case home, camera, viewer
}

/// Estado de la app: la clave de casa (en el llavero), la pantalla y su controlador.
@Observable @MainActor
final class AppModel {
    private(set) var house: HouseKey?
    private(set) var screen: Screen = .home
    private(set) var camera: CameraController?
    private(set) var viewer: ViewerController?
    /// Un enlace que no vale o que no se puede usar ahora, para decirlo en el inicio.
    var linkProblem: String?
    /// Un enlace de otra casa que espera confirmación antes de sustituir el emparejamiento.
    var pendingKey: HouseKey?

    /// Identificador de este dispositivo, el mismo en cada conexión.
    let deviceID: String = {
        let key = "bm.dispositivo"
        if let id = UserDefaults.standard.string(forKey: key) { return id }
        let id = UUID().uuidString
        UserDefaults.standard.set(id, forKey: key)
        return id
    }()

    init() {
        house = Keychain.loadHouseKey()
    }

    /// Un enlace `babymonitor://casa#…` de fuera (cámara del sistema, un mensaje, otra app).
    /// Nunca sustituye en silencio el emparejamiento que ya hay, y en modo cámara no se usa.
    func open(_ url: URL) {
        guard let key = PairingLink.key(from: url) else {
            linkProblem = "Ese enlace no es de una cámara del monitor."
            return
        }
        guard screen != .camera else {
            linkProblem = "Este dispositivo está en modo cámara: el enlace no se ha usado."
            return
        }
        if let house, house != key {
            pendingKey = key
            return
        }
        pair(with: key)
        openViewer()
    }

    func confirmPendingKey() {
        guard let key = pendingKey else { return }
        pendingKey = nil
        goHome()
        pair(with: key)
        openViewer()
    }

    func pair(with key: HouseKey) {
        Keychain.saveHouseKey(key)
        house = key
        linkProblem = nil
    }

    func openCamera() {
        guard screen == .home else { return }
        let key: HouseKey
        if let house {
            key = house
        } else {
            key = HouseKey.random()
            pair(with: key)
        }
        camera = CameraController(house: key, deviceID: deviceID)
        screen = .camera
    }

    func openViewer() {
        guard let house, screen != .viewer else { return }
        viewer = ViewerController(house: house, deviceID: deviceID)
        screen = .viewer
    }

    func goHome() {
        camera?.stop()
        viewer?.stop()
        camera = nil
        viewer = nil
        screen = .home
    }

    func unpair() {
        goHome()
        Keychain.deleteHouseKey()
        house = nil
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        ZStack {
            Palette.background.ignoresSafeArea()
            if model.screen == .camera, let camera = model.camera, let house = model.house {
                CameraView(controller: camera, house: house) { model.goHome() }
            } else if model.screen == .viewer, let viewer = model.viewer {
                ViewerView(controller: viewer) { model.goHome() }
            } else {
                HomeView()
            }
        }
        .alert("¿Cambiar de cámara?", isPresented: Binding(
            get: { model.pendingKey != nil },
            set: { if !$0 { model.pendingKey = nil } }
        )) {
            Button("Cambiar", role: .destructive) { model.confirmPendingKey() }
            Button("Cancelar", role: .cancel) { model.pendingKey = nil }
        } message: {
            Text("Este enlace es de otra cámara. Si cambias, este dispositivo deja de ver la cámara de ahora.")
        }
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
}
