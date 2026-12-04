import AVFoundation
import Network
import SwiftUI
import WebRTC

// Papel de espectador: busca la cámara (o va a una dirección escrita a mano), recibe vídeo y
// sonido, vigila los latidos y hace sonar la alarma a los 8 s sin latido o al perder la cámara.
final class ViewerModel: ObservableObject {
    @Published var status = "Empezando"
    @Published var track: RTCVideoTrack?
    @Published var manualAddress = ""
    @Published var alarming = false

    private var rtc: Rtc?
    private let browser = CameraBrowser()
    private let frames = FrameWatcher()
    private var link: LineConnection?
    private var peer: ViewerPeer?
    private var manualEndpoint: NWEndpoint?
    private var lastBeat: Date?
    // Se ha recibido algún latido alguna vez: a partir de ahí, perder la cámara es alarma.
    private var everHadBeat = false
    private var alarmAt: Date?
    private var enteredAt = Date()
    private var firstImageSeen = false
    private var started = false
    private var timers: [Timer] = []

    func start() {
        guard !started else { return }
        started = true
        enteredAt = Date()
        // El micrófono no se pide: solo se apunta lo que haga el sistema por su cuenta.
        Log.shared.add("Espectador: entra; micrófono \(AudioSetup.micPermission())")
        AudioSetup.viewer()
        rtc = Rtc()
        Alarm.prepare()
        browser.onFound = { [weak self] endpoint in
            guard let self, self.link == nil else { return }
            Log.shared.add("Cámara encontrada: \(endpoint)")
            self.connect(endpoint)
        }
        search()
        timers.append(commonTimer(1) { [weak self] in
            self?.checkBeats()
        })
        timers.append(commonTimer(0.5) { [weak self] in
            self?.frames.check()
        })
        timers.append(commonTimer(10) { [weak self] in
            self?.peer?.logInboundStats()
        })
    }

    private func search() {
        guard link == nil else { return }
        if let manualEndpoint {
            connect(manualEndpoint)
        } else {
            status = alarming ? "Sin señal · buscando la cámara" : "Buscando la cámara en la wifi"
            browser.start()
        }
    }

    // "host:puerto" escrito a mano.
    func connectManually() {
        let text = manualAddress.trimmingCharacters(in: .whitespaces)
        guard let colon = text.lastIndex(of: ":"),
              let number = UInt16(text[text.index(after: colon)...]),
              let port = NWEndpoint.Port(rawValue: number) else {
            Log.shared.add("Dirección no válida: \(text)")
            return
        }
        let host = String(text[..<colon])
        manualEndpoint = .hostPort(host: NWEndpoint.Host(host), port: port)
        Log.shared.add("Dirección a mano: \(host):\(port)")
        browser.stop()
        teardown("cambio a dirección a mano")
        search()
    }

    private func connect(_ endpoint: NWEndpoint) {
        guard link == nil, let rtc else { return }
        browser.stop()
        if !alarming { status = "Conectando" }
        Log.shared.add("Conectando a \(endpoint)")
        let link = LineConnection(NWConnection(to: endpoint, using: .tcp), name: "cámara")
        self.link = link
        // Lista pero sin latido en 15 s (p. ej. una cámara suspendida que aún completa el saludo
        // TCP): se cierra como un fallo, para que se vuelva a buscar.
        link.onReady = { [weak self, weak link] in
            DispatchQueue.main.asyncAfter(deadline: .now() + 15) {
                guard let self, let link, self.link === link, self.lastBeat == nil else { return }
                link.fail("conectado pero sin latido en 15 s")
            }
        }
        link.onMessage = { [weak self] message in
            guard let self, message.type == "offer" else { return }
            self.peer?.closePeer("oferta nueva")
            let peer = ViewerPeer(tag: "cámara")
            self.peer = peer
            peer.onVideoTrack = { [weak self] track in self?.attach(track) }
            peer.onBeat = { [weak self] in self?.beat() }
            peer.answer(offer: message.sdp, rtc: rtc) { [weak self] sdp in
                self?.link?.send(SignalMessage(type: "answer", sdp: sdp))
            }
        }
        link.onClose = { [weak self] why in
            guard let self else { return }
            // Perder la cámara después de haberla tenido es alarma, y suena antes de cerrar nada.
            if self.everHadBeat && !self.alarming {
                self.raiseAlarm("se pierde la conexión con la cámara (\(why))")
            }
            Log.shared.add("Espectador: conexión con la cámara terminada (\(why)); se vuelve a buscar en 3 s")
            self.teardown("TCP cerrada")
            self.afterTeardown()
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
                self?.search()
            }
        }
        link.start()
    }

    private func attach(_ track: RTCVideoTrack) {
        self.track?.remove(frames)
        self.track = track
        frames.reset()
        track.add(frames)
    }

    private func teardown(_ why: String) {
        peer?.closePeer(why)
        peer = nil
        link?.close()
        link = nil
        track?.remove(frames)
        track = nil
        frames.reset()
        lastBeat = nil
    }

    // Tras cerrar la conexión WebRTC, la alarma tiene que seguir sonando: es lo que mantiene viva
    // la app en segundo plano mientras vuelve a buscar.
    private func afterTeardown() {
        guard alarming else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
            Alarm.ensurePlaying()
        }
    }

    private func raiseAlarm(_ why: String) {
        alarming = true
        alarmAt = Date()
        status = "Sin señal"
        Log.shared.add("Alarma por: \(why)")
        Alarm.start()
    }

    private func beat() {
        let now = Date()
        if let lastBeat {
            let gap = now.timeIntervalSince(lastBeat)
            if gap > 3 { Log.shared.add("Latido tarde: \(String(format: "%.1f", gap)) s desde el anterior") }
        } else {
            Log.shared.add("Primer latido de esta conexión, \(String(format: "%.1f", now.timeIntervalSince(enteredAt))) s desde entrar; micrófono \(AudioSetup.micPermission()); \(AudioSetup.route())")
        }
        lastBeat = now
        everHadBeat = true
        status = "En directo"
        if alarming {
            alarming = false
            Alarm.stop()
            let seconds = alarmAt.map { now.timeIntervalSince($0) } ?? 0
            Log.shared.add("Reconectado: \(String(format: "%.1f", seconds)) s desde la alarma")
        }
    }

    private func checkBeats() {
        guard let lastBeat, !alarming else { return }
        let gap = Date().timeIntervalSince(lastBeat)
        guard gap > 8 else { return }
        // La alarma suena antes de cerrar la conexión.
        raiseAlarm("8 s sin latido (último hace \(String(format: "%.1f", gap)) s)")
        teardown("sin latido")
        afterTeardown()
        search()
    }

    func silence() {
        Alarm.stop()
    }

    func firstImage(_ size: CGSize) {
        if !firstImageSeen {
            firstImageSeen = true
            Log.shared.add("Primera imagen \(Int(size.width))x\(Int(size.height)), \(String(format: "%.1f", Date().timeIntervalSince(enteredAt))) s desde pulsar Espectador")
        } else {
            Log.shared.add("Tamaño de vídeo: \(Int(size.width))x\(Int(size.height))")
        }
    }
}

// Cuenta los fotogramas que llegan de la pista remota: apunta "vídeo parado" a los 2 s sin
// fotogramas y "vídeo vuelve tras X s" con el siguiente.
final class FrameWatcher: NSObject, RTCVideoRenderer {
    private let lock = NSLock()
    private var lastFrame: Date?
    private var stoppedSince: Date?

    func setSize(_ size: CGSize) {}

    func renderFrame(_ frame: RTCVideoFrame?) {
        guard frame != nil else { return }
        let now = Date()
        lock.lock()
        let stopped = stoppedSince
        stoppedSince = nil
        lastFrame = now
        lock.unlock()
        if let stopped {
            let seconds = now.timeIntervalSince(stopped)
            DispatchQueue.main.async {
                Log.shared.add("Vídeo vuelve tras \(String(format: "%.1f", seconds)) s")
            }
        }
    }

    // Cada medio segundo desde el hilo principal.
    func check() {
        lock.lock()
        var since: Date?
        if let lastFrame, stoppedSince == nil, Date().timeIntervalSince(lastFrame) > 2 {
            stoppedSince = lastFrame
            since = lastFrame
        }
        lock.unlock()
        if let since {
            Log.shared.add("Vídeo parado (último fotograma hace \(String(format: "%.1f", Date().timeIntervalSince(since))) s)")
        }
    }

    func reset() {
        lock.lock()
        lastFrame = nil
        stoppedSince = nil
        lock.unlock()
    }
}

// Vídeo recibido, pintado con Metal.
struct RemoteVideo: UIViewRepresentable {
    let track: RTCVideoTrack?
    let onSize: (CGSize) -> Void

    final class Coordinator: NSObject, RTCVideoViewDelegate {
        var track: RTCVideoTrack?
        var onSize: ((CGSize) -> Void)?

        func videoView(_ videoView: RTCVideoRenderer, didChangeVideoSize size: CGSize) {
            DispatchQueue.main.async { self.onSize?(size) }
        }
    }

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIView(context: Context) -> RTCMTLVideoView {
        let view = RTCMTLVideoView(frame: .zero)
        view.videoContentMode = .scaleAspectFit
        view.delegate = context.coordinator
        return view
    }

    func updateUIView(_ uiView: RTCMTLVideoView, context: Context) {
        context.coordinator.onSize = onSize
        if context.coordinator.track !== track {
            context.coordinator.track?.remove(uiView)
            track?.add(uiView)
            context.coordinator.track = track
        }
    }
}

struct ViewerScreen: View {
    @StateObject private var model = ViewerModel()

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Espectador · \(model.status)").font(.headline)
            RemoteVideo(track: model.track) { size in model.firstImage(size) }
                .frame(maxWidth: .infinity)
                .frame(height: 260)
                .background(Color.black)
            HStack {
                TextField("dirección:puerto", text: $model.manualAddress)
                    .textFieldStyle(.roundedBorder)
                    .keyboardType(.numbersAndPunctuation)
                    .autocorrectionDisabled()
                Button("Conectar") { model.connectManually() }
            }
            if model.alarming {
                Button("Silenciar alarma") { model.silence() }
                    .buttonStyle(.borderedProminent)
                    .tint(.red)
            }
            LogView()
        }
        .padding(8)
        .onAppear { model.start() }
    }
}
