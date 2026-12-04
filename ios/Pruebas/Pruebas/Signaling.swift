import Foundation
import Network

// Señalización en claro por la wifi: la cámara escucha en TCP y se anuncia por DNS-SD; el
// espectador la busca o conecta a una dirección escrita a mano. Una línea JSON por mensaje.

let serviceType = "_dtl-babymon._tcp"

struct SignalMessage: Codable {
    let type: String // "offer" | "answer"
    let sdp: String
}

// Una conexión TCP que lee y escribe líneas JSON.
final class LineConnection {
    let connection: NWConnection
    let name: String
    var onReady: (() -> Void)?
    var onMessage: ((SignalMessage) -> Void)?
    var onClose: ((String) -> Void)?
    private var buffer = Data()
    private var closed = false
    private var ready = false
    private var waitingSince: Date?

    init(_ connection: NWConnection, name: String) {
        self.connection = connection
        self.name = name
    }

    func start() {
        connection.stateUpdateHandler = { [weak self] state in
            guard let self else { return }
            Log.shared.add("[\(self.name)] NWConnection: \(state)")
            if case .waiting = state {} else { self.waitingSince = nil }
            switch state {
            case .ready:
                self.ready = true
                if let path = self.connection.currentPath {
                    Log.shared.add("[\(self.name)] ruta: local \(String(describing: path.localEndpoint)) remota \(String(describing: path.remoteEndpoint)) interfaces \(path.availableInterfaces.map { "\($0.name)(\($0.type))" })")
                }
                self.onReady?()
            case .failed(let error):
                self.finish("falló: \(error) / \(error.debugDescription)")
            case .waiting(let error):
                Log.shared.add("[\(self.name)] esperando: \(error.debugDescription)")
                // Más de 5 s esperando cuenta como fallo, para que se vuelva a buscar.
                if self.waitingSince == nil {
                    let since = Date()
                    self.waitingSince = since
                    DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in
                        guard let self, self.waitingSince == since else { return }
                        self.finish("más de 5 s esperando: \(error.debugDescription)")
                    }
                }
            case .cancelled:
                self.finish("cancelada")
            default:
                break
            }
        }
        connection.start(queue: .main)
        receive()
        // Sin estar lista en 10 s, también es un fallo.
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in
            guard let self, !self.ready else { return }
            self.finish("no está lista a los 10 s")
        }
    }

    private func receive() {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] data, _, isComplete, error in
            guard let self else { return }
            if let data, !data.isEmpty {
                self.buffer.append(data)
                while let newline = self.buffer.firstIndex(of: 0x0A) {
                    let line = self.buffer.subdata(in: self.buffer.startIndex..<newline)
                    self.buffer.removeSubrange(self.buffer.startIndex...newline)
                    if let message = try? JSONDecoder().decode(SignalMessage.self, from: line) {
                        Log.shared.add("[\(self.name)] recibido \(message.type) (\(message.sdp.count) caracteres)")
                        self.onMessage?(message)
                    } else {
                        Log.shared.add("[\(self.name)] línea no válida (\(line.count) bytes)")
                    }
                }
            }
            if let error {
                self.finish("error al recibir: \(error)")
                return
            }
            if isComplete {
                self.finish("cerrada por el otro lado")
                return
            }
            self.receive()
        }
    }

    func send(_ message: SignalMessage) {
        guard var data = try? JSONEncoder().encode(message) else { return }
        data.append(0x0A)
        Log.shared.add("[\(name)] enviado \(message.type) (\(message.sdp.count) caracteres)")
        connection.send(content: data, completion: .contentProcessed { [name] error in
            if let error { Log.shared.add("[\(name)] error al enviar: \(error)") }
        })
    }

    // Cierra sin avisar a onClose (lo usa quien cierra a propósito).
    func close() {
        onClose = nil
        finish("cerrada por esta app")
    }

    private func finish(_ why: String) {
        guard !closed else { return }
        closed = true
        Log.shared.add("[\(name)] conexión terminada: \(why)")
        let callback = onClose
        onClose = nil
        connection.cancel()
        callback?(why)
    }
}

// Cámara: escucha TCP en un puerto libre y lo anuncia como _dtl-babymon._tcp.
final class CameraListener {
    var onConnection: ((NWConnection) -> Void)?
    var onPort: ((UInt16) -> Void)?
    private var listener: NWListener?
    // Puerto fijo, para que la dirección escrita a mano siga valiendo tras reiniciar la cámara.
    static let fixedPort: UInt16 = 48612
    private var useFixedPort = true

    func start() {
        do {
            let listener: NWListener
            if useFixedPort, let port = NWEndpoint.Port(rawValue: CameraListener.fixedPort) {
                listener = try NWListener(using: .tcp, on: port)
            } else {
                Log.shared.add("NWListener: se usa un puerto que elija el sistema")
                listener = try NWListener(using: .tcp)
            }
            // Nombre fijo: con nil se anunciaría el nombre del iPhone, y acabaría en los registros.
            listener.service = NWListener.Service(name: "camara-pruebas", type: serviceType)
            listener.stateUpdateHandler = { [weak self, weak listener] state in
                Log.shared.add("NWListener: \(state)")
                switch state {
                case .ready:
                    if let port = listener?.port { self?.onPort?(port.rawValue) }
                case .failed(let error):
                    if case .posix(let code) = error, code == .EADDRINUSE, self?.useFixedPort == true {
                        Log.shared.add("NWListener: el puerto \(CameraListener.fixedPort) está ocupado")
                        self?.useFixedPort = false
                    }
                    Log.shared.add("NWListener falló: \(error.debugDescription); se vuelve a abrir en 2 s")
                    listener?.cancel()
                    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self?.start() }
                default:
                    break
                }
            }
            listener.serviceRegistrationUpdateHandler = { change in
                Log.shared.add("Anuncio DNS-SD: \(change)")
            }
            listener.newConnectionHandler = { [weak self] connection in
                Log.shared.add("Conexión entrante de \(connection.endpoint)")
                self?.onConnection?(connection)
            }
            listener.start(queue: .main)
            self.listener = listener
        } catch {
            Log.shared.add("NWListener no se pudo crear: \(error)")
            if useFixedPort {
                useFixedPort = false
                DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in self?.start() }
            }
        }
    }
}

// Espectador: busca la cámara por DNS-SD.
final class CameraBrowser {
    var onFound: ((NWEndpoint) -> Void)?
    private var browser: NWBrowser?

    func start() {
        stop()
        Log.shared.add("NWBrowser: empieza a buscar \(serviceType)")
        let browser = NWBrowser(for: .bonjour(type: serviceType, domain: nil), using: .tcp)
        browser.stateUpdateHandler = { state in
            Log.shared.add("NWBrowser: \(state)")
            if case .failed(let error) = state {
                Log.shared.add("NWBrowser falló: \(error.debugDescription)")
            }
            if case .waiting(let error) = state {
                Log.shared.add("NWBrowser esperando: \(error.debugDescription)")
            }
        }
        browser.browseResultsChangedHandler = { [weak self] results, changes in
            for change in changes {
                Log.shared.add("NWBrowser cambio: \(change)")
            }
            if let first = results.first {
                self?.onFound?(first.endpoint)
            }
        }
        browser.start(queue: .main)
        self.browser = browser
    }

    func stop() {
        if browser != nil { Log.shared.add("NWBrowser: deja de buscar") }
        browser?.cancel()
        browser = nil
    }
}

// Direcciones IPv4 de la cámara, para escribirlas a mano en el espectador.
func localIPv4Addresses() -> [String] {
    var result: [String] = []
    var ifaddr: UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&ifaddr) == 0, let first = ifaddr else { return [] }
    defer { freeifaddrs(ifaddr) }
    for pointer in sequence(first: first, next: { $0.pointee.ifa_next }) {
        let flags = Int32(pointer.pointee.ifa_flags)
        guard let address = pointer.pointee.ifa_addr,
              address.pointee.sa_family == UInt8(AF_INET),
              (flags & IFF_UP) != 0,
              (flags & IFF_LOOPBACK) == 0 else { continue }
        var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
        if getnameinfo(address, socklen_t(address.pointee.sa_len), &host, socklen_t(host.count), nil, 0, NI_NUMERICHOST) == 0 {
            result.append("\(String(cString: pointer.pointee.ifa_name)) \(String(cString: host))")
        }
    }
    return result
}
