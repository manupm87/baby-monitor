import Foundation
import SwiftUI
import UIKit

// Registro de las pruebas: cada línea con la hora, en pantalla y en Documents/registro.txt.
final class Log: ObservableObject {
    static let shared = Log()

    @Published private(set) var lines: [String] = []
    let fileURL: URL
    private let queue = DispatchQueue(label: "registro")
    private let formatter: DateFormatter
    private var observers: [NSObjectProtocol] = []

    private init() {
        let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        fileURL = docs.appendingPathComponent("registro.txt")
        formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "HH:mm:ss.SSS"
    }

    func add(_ line: String) {
        let stamped = "\(formatter.string(from: Date())) \(line)"
        NSLog("%@", stamped)
        let url = fileURL
        queue.async {
            let data = Data((stamped + "\n").utf8)
            if let handle = try? FileHandle(forWritingTo: url) {
                handle.seekToEndOfFile()
                handle.write(data)
                try? handle.close()
            } else {
                try? data.write(to: url)
            }
        }
        DispatchQueue.main.async {
            self.lines.append(stamped)
            if self.lines.count > 400 {
                self.lines.removeFirst(self.lines.count - 400)
            }
        }
    }

    // Cabecera de cada arranque (modelo y versión de iOS, sin el nombre del dispositivo) y
    // los cambios de ciclo de vida de la app, que cuentan en las pruebas de bloqueo.
    func startSession() {
        var info = utsname()
        uname(&info)
        let model = withUnsafeBytes(of: &info.machine) { raw in
            String(decoding: raw.prefix(while: { $0 != 0 }), as: UTF8.self)
        }
        add("===== Arranque: \(model), iOS \(UIDevice.current.systemVersion), fecha \(Date())")

        let center = NotificationCenter.default
        let events: [(Notification.Name, String)] = [
            (UIApplication.didEnterBackgroundNotification, "app: a segundo plano"),
            (UIApplication.willEnterForegroundNotification, "app: vuelve a primer plano"),
            (UIApplication.didBecomeActiveNotification, "app: activa"),
            (UIApplication.willResignActiveNotification, "app: deja de estar activa"),
            (UIApplication.protectedDataWillBecomeUnavailableNotification, "app: pantalla bloqueada (datos protegidos)"),
            (UIApplication.protectedDataDidBecomeAvailableNotification, "app: pantalla desbloqueada (datos protegidos)"),
            (UIApplication.willTerminateNotification, "app: se cierra"),
            (ProcessInfo.thermalStateDidChangeNotification, "temperatura cambia"),
        ]
        for (name, text) in events {
            observers.append(center.addObserver(forName: name, object: nil, queue: .main) { _ in
                if name == ProcessInfo.thermalStateDidChangeNotification {
                    self.add("\(text): \(thermalName(ProcessInfo.processInfo.thermalState))")
                } else {
                    self.add(text)
                }
            })
        }
    }
}

// Temporizador en el bucle principal en modo .common: sigue latiendo mientras se desplaza una lista.
@discardableResult
func commonTimer(_ interval: TimeInterval, _ block: @escaping () -> Void) -> Timer {
    let timer = Timer(timeInterval: interval, repeats: true) { _ in block() }
    RunLoop.main.add(timer, forMode: .common)
    return timer
}

func thermalName(_ state: ProcessInfo.ThermalState) -> String {
    switch state {
    case .nominal: return "nominal"
    case .fair: return "fair"
    case .serious: return "serious"
    case .critical: return "critical"
    @unknown default: return "desconocido(\(state.rawValue))"
    }
}

// Lista del registro con el botón "Compartir registro".
struct LogView: View {
    @ObservedObject var log = Log.shared

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ShareLink("Compartir registro", item: log.fileURL)
                .font(.footnote)
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 1) {
                        ForEach(Array(log.lines.enumerated()), id: \.offset) { index, line in
                            Text(line)
                                .font(.system(size: 10, design: .monospaced))
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .id(index)
                        }
                    }
                }
                .onChange(of: log.lines.count) { count in
                    if count > 0 { proxy.scrollTo(count - 1, anchor: .bottom) }
                }
            }
        }
    }
}
