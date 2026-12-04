import SwiftUI

// App de pruebas de la fase 0: de usar y tirar. Solo mide y apunta en el registro.
@main
struct PruebasApp: App {
    init() {
        Log.shared.startSession()
    }

    var body: some Scene {
        WindowGroup {
            RootView()
        }
    }
}

enum Role {
    case start, camera, viewer
}

// Pantalla inicial: se elige el papel una vez. Para cambiar de papel se cierra la app.
struct RootView: View {
    @State private var role: Role = .start

    var body: some View {
        switch role {
        case .camera:
            CameraScreen()
        case .viewer:
            ViewerScreen()
        case .start:
            VStack(spacing: 16) {
                Text("Pruebas de la fase 0").font(.headline)
                Button("Cámara") {
                    Log.shared.add("Papel elegido: cámara")
                    role = .camera
                }
                .buttonStyle(.borderedProminent)
                Button("Espectador") {
                    Log.shared.add("Papel elegido: espectador")
                    role = .viewer
                }
                .buttonStyle(.borderedProminent)
                LogView()
            }
            .padding()
        }
    }
}
