import AVFoundation
import Network
import SwiftUI
import UIKit
import WebRTC

// Papel de cámara: emite a todos los espectadores que se conecten y lo apunta todo.
final class CameraModel: ObservableObject {
    @Published var port: UInt16?
    @Published var addresses: [String] = []
    @Published var viewers = 0
    @Published var measuredFps = 0.0
    @Published var lensNames: [String] = []
    @Published var dimmed = false

    // Controles de exposición (índices de las listas de abajo).
    // Antes de que arranque la primera captura, cambiar la lente no hace nada.
    @Published var lens = 0 { didSet { if lens != oldValue && media?.device != nil { switchLens() } } }
    @Published var fps = 15 { didSet { applyExposure() } }
    @Published var durationIndex = 0 { didSet { applyExposure() } }
    @Published var isoIndex = 0 { didSet { applyExposure() } }
    @Published var lowLight = false { didSet { applyLowLight() } }
    // Prueba 3.2: mantener el micrófono grabando aunque no haya espectadores.
    @Published var micWithoutViewers = true {
        didSet {
            Log.shared.add("Micrófono abierto sin espectadores: \(micWithoutViewers ? "sí" : "no")")
            updateMic()
        }
    }

    static let fpsOptions = [15, 10, 5, 3]
    static let durationOptions: [Int?] = [nil, 30, 15, 8, 5, 3] // denominador: 1/30 s…; nil = auto
    static let isoOptions: [Float?] = [nil, 0.25, 0.5, 0.75, 1.0] // parte del rango; nil = auto

    private var rtc: Rtc?
    private var media: CameraMedia?
    private var mic: MicKeeper?
    private let listener = CameraListener()
    private var peers: [ObjectIdentifier: CameraPeer] = [:]
    private var nextViewer = 1
    private var lenses: [AVCaptureDevice] = []
    private var started = false
    private var lastTouch = Date()
    private var savedBrightness: CGFloat = 0.5
    private var lastFrames = 0
    private var minuteFrames = 0
    private var timers: [Timer] = []
    private var observers: [NSObjectProtocol] = []

    var captureSession: AVCaptureSession? { media?.capturer.captureSession }

    func start() {
        guard !started else { return }
        started = true
        AudioSetup.camera()
        let rtc = Rtc()
        let media = CameraMedia(rtc: rtc)
        self.rtc = rtc
        self.media = media
        mic = MicKeeper(rtc: rtc, media: media)

        lenses = Exposure.rearLenses()
        lensNames = lenses.map { $0.localizedName }
        for device in lenses {
            Log.shared.add("Lente: \(Exposure.describe(device: device))")
        }
        guard let first = lenses.first(where: { $0.deviceType == .builtInWideAngleCamera }) ?? lenses.first else {
            Log.shared.add("Cámara: no hay lentes traseras")
            return
        }
        lens = lenses.firstIndex(of: first) ?? 0
        // Permisos de cámara y micrófono pedidos a propósito, con la respuesta en el registro.
        requestPermissions { [weak self] in
            guard let self else { return }
            media.start(device: first, fps: self.fps) { [weak self] in
                self?.applyExposure()
                self?.updateMic()
            }
        }

        listener.onPort = { [weak self] port in
            self?.port = port
            self?.addresses = localIPv4Addresses()
            Log.shared.add("Cámara escuchando en el puerto \(port); direcciones \(localIPv4Addresses())")
        }
        listener.onConnection = { [weak self] connection in
            self?.accept(connection)
        }
        listener.start()

        // Pantalla: sin bloqueo automático; batería vigilada para el registro de la noche.
        UIApplication.shared.isIdleTimerDisabled = true
        UIDevice.current.isBatteryMonitoringEnabled = true
        watchCaptureSession(media.capturer.captureSession)
        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.undim()
        })
        observers.append(center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.logExposure("vuelta a primer plano")
        })

        timers.append(commonTimer(1) { [weak self] in
            self?.everySecond()
        })
        timers.append(commonTimer(60) { [weak self] in
            self?.everyMinute()
        })
    }

    private func requestPermissions(_ done: @escaping () -> Void) {
        Log.shared.add("Permiso de cámara: se pide (estado \(AVCaptureDevice.authorizationStatus(for: .video).rawValue))")
        AVCaptureDevice.requestAccess(for: .video) { video in
            Log.shared.add("Permiso de cámara: \(video ? "concedido" : "denegado")")
            Log.shared.add("Permiso de micrófono: se pide (\(AudioSetup.micPermission()))")
            AVAudioSession.sharedInstance().requestRecordPermission { audio in
                Log.shared.add("Permiso de micrófono: \(audio ? "concedido" : "denegado")")
                DispatchQueue.main.async(execute: done)
            }
        }
    }

    private func updateMic() {
        guard let mic, media?.device != nil else { return }
        if micWithoutViewers { mic.start() } else { mic.stop() }
    }

    private func logExposure(_ why: String) {
        guard let device = media?.device else { return }
        Log.shared.add("Exposición real (\(why)): \(Exposure.current(device))")
    }

    private func accept(_ connection: NWConnection) {
        guard let rtc, let media else { return }
        let number = nextViewer
        nextViewer += 1
        let link = LineConnection(connection, name: "espectador \(number)")
        let peer = CameraPeer(number: number, link: link)
        let key = ObjectIdentifier(peer)
        peers[key] = peer
        viewers = peers.count
        Log.shared.add("Espectador \(number) entra desde \(connection.endpoint); espectadores: \(peers.count)")
        peer.onGone = { [weak self] in
            guard let self else { return }
            self.peers[key] = nil
            self.viewers = self.peers.count
            Log.shared.add("Espectador \(number) sale; espectadores: \(self.peers.count)")
        }
        link.onReady = { [weak peer] in
            peer?.start(rtc: rtc, media: media)
        }
        link.onClose = { [weak peer] why in
            peer?.leave("TCP antes de empezar: \(why)")
        }
        link.start()
    }

    // MARK: exposición y lentes

    private func switchLens() {
        guard let media, lenses.indices.contains(lens) else { return }
        let device = lenses[lens]
        Log.shared.add("Lente pedida: \(device.localizedName)")
        media.start(device: device, fps: fps) { [weak self] in
            Log.shared.add("Lente en uso: \(Exposure.describe(device: device))")
            // applyLowLight también vuelve a aplicar la exposición.
            self?.applyLowLight()
        }
        touched()
    }

    private func applyExposure() {
        guard let device = media?.device else { return }
        let duration = Self.durationOptions[durationIndex].map { CMTimeMake(value: 1, timescale: Int32($0)) }
        let format = device.activeFormat
        let iso = Self.isoOptions[isoIndex].map { format.minISO + $0 * (format.maxISO - format.minISO) }
        // Con el refuerzo de poca luz, la duración máxima de fotograma queda libre.
        Exposure.apply(device: device, fps: fps, duration: duration, iso: iso, freeMaxFrameDuration: lowLight)
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
            guard let self else { return }
            Log.shared.add("Exposición: fps reales medidos \(String(format: "%.1f", self.measuredFps))")
        }
        touched()
    }

    private func applyLowLight() {
        guard let device = media?.device else { return }
        applyExposure()
        Exposure.setLowLightBoost(device: device, on: lowLight)
        touched()
    }

    // MARK: interrupciones de la captura

    private func watchCaptureSession(_ session: AVCaptureSession) {
        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: AVCaptureSession.wasInterruptedNotification, object: session, queue: .main) { note in
            var reason = "?"
            if let raw = note.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int,
               let value = AVCaptureSession.InterruptionReason(rawValue: raw) {
                reason = interruptionName(value)
            }
            Log.shared.add("Captura interrumpida: \(reason)")
        })
        observers.append(center.addObserver(forName: AVCaptureSession.interruptionEndedNotification, object: session, queue: .main) { [weak self] _ in
            Log.shared.add("Captura: termina la interrupción")
            // Por si el capturador ha vuelto a configurar el dispositivo.
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self?.logExposure("tras la interrupción") }
        })
        observers.append(center.addObserver(forName: AVCaptureSession.runtimeErrorNotification, object: session, queue: .main) { note in
            let error = note.userInfo?[AVCaptureSessionErrorKey] as? NSError
            Log.shared.add("Captura: error \(String(describing: error))")
        })
        observers.append(center.addObserver(forName: AVCaptureSession.didStartRunningNotification, object: session, queue: .main) { _ in
            Log.shared.add("Captura: en marcha")
        })
        observers.append(center.addObserver(forName: AVCaptureSession.didStopRunningNotification, object: session, queue: .main) { _ in
            Log.shared.add("Captura: parada")
        })
    }

    // MARK: pantalla negra y registro de la noche

    private func everySecond() {
        guard let media else { return }
        let total = media.counter.total
        measuredFps = Double(total - lastFrames)
        lastFrames = total
        if !dimmed && Date().timeIntervalSince(lastTouch) > 10 {
            dim()
        }
    }

    private func everyMinute() {
        guard let media else { return }
        let total = media.counter.total
        let fpsMinute = Double(total - minuteFrames) / 60
        minuteFrames = total
        let device = UIDevice.current
        let level = device.batteryLevel < 0 ? "?" : "\(Int((device.batteryLevel * 100).rounded())) %"
        Log.shared.add("Noche: temperatura \(thermalName(ProcessInfo.processInfo.thermalState)), batería \(level) \(batteryName(device.batteryState)), fps reales \(String(format: "%.1f", fpsMinute)), espectadores \(peers.count), micrófono sin espectadores \(mic?.status ?? "?"); exposición \(media.device.map { Exposure.current($0) } ?? "?")")
    }

    func touched() {
        lastTouch = Date()
    }

    private func dim() {
        savedBrightness = UIScreen.main.brightness
        UIScreen.main.brightness = 0
        dimmed = true
        Log.shared.add("Pantalla: negra, brillo 0 (antes \(String(format: "%.2f", savedBrightness)))")
    }

    func undim() {
        touched()
        guard dimmed else { return }
        UIScreen.main.brightness = savedBrightness
        dimmed = false
        Log.shared.add("Pantalla: vuelve, brillo \(String(format: "%.2f", savedBrightness))")
    }
}

func interruptionName(_ reason: AVCaptureSession.InterruptionReason) -> String {
    switch reason {
    case .videoDeviceNotAvailableInBackground: return "cámara no disponible en segundo plano"
    case .audioDeviceInUseByAnotherClient: return "micrófono en uso por otra app"
    case .videoDeviceInUseByAnotherClient: return "cámara en uso por otra app"
    case .videoDeviceNotAvailableWithMultipleForegroundApps: return "varias apps delante"
    case .videoDeviceNotAvailableDueToSystemPressure: return "presión del sistema (temperatura)"
    default: return "otro motivo (\(reason.rawValue))"
    }
}

func batteryName(_ state: UIDevice.BatteryState) -> String {
    switch state {
    case .unknown: return "desconocido"
    case .unplugged: return "sin enchufar"
    case .charging: return "cargando"
    case .full: return "llena"
    @unknown default: return "?"
    }
}

// Vista previa local de la cámara.
struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession

    func makeUIView(context: Context) -> RTCCameraPreviewView {
        let view = RTCCameraPreviewView()
        view.captureSession = session
        return view
    }

    func updateUIView(_ uiView: RTCCameraPreviewView, context: Context) {}
}

struct CameraScreen: View {
    @StateObject private var model = CameraModel()

    var body: some View {
        ZStack {
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .top) {
                    if let session = model.captureSession {
                        CameraPreview(session: session)
                            .frame(width: 120, height: 160)
                            .background(Color.black)
                    }
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Cámara").font(.headline)
                        Text("Puerto: \(model.port.map { String($0) } ?? "…")")
                        ForEach(model.addresses, id: \.self) { address in
                            Text("\(address):\(model.port.map { String($0) } ?? "…")")
                        }
                        Text("Espectadores: \(model.viewers)")
                        Text("fps reales: \(String(format: "%.0f", model.measuredFps))")
                    }
                    .font(.footnote)
                }
                controls
                LogView()
            }
            .padding(8)
            .simultaneousGesture(TapGesture().onEnded { model.touched() })

            if model.dimmed {
                Color.black
                    .ignoresSafeArea()
                    .onTapGesture { model.undim() }
            }
        }
        .onAppear { model.start() }
    }

    private var controls: some View {
        VStack(alignment: .leading, spacing: 4) {
            if !model.lensNames.isEmpty {
                Picker("Lente", selection: $model.lens) {
                    ForEach(model.lensNames.indices, id: \.self) { Text(model.lensNames[$0]).tag($0) }
                }
                .pickerStyle(.segmented)
            }
            Picker("fps", selection: $model.fps) {
                ForEach(CameraModel.fpsOptions, id: \.self) { Text("\($0) fps").tag($0) }
            }
            .pickerStyle(.segmented)
            Picker("Duración", selection: $model.durationIndex) {
                ForEach(CameraModel.durationOptions.indices, id: \.self) { index in
                    Text(CameraModel.durationOptions[index].map { "1/\($0)" } ?? "auto").tag(index)
                }
            }
            .pickerStyle(.segmented)
            Picker("ISO", selection: $model.isoIndex) {
                ForEach(CameraModel.isoOptions.indices, id: \.self) { index in
                    Text(CameraModel.isoOptions[index].map { "ISO \(Int($0 * 100)) %" } ?? "ISO auto").tag(index)
                }
            }
            .pickerStyle(.segmented)
            Toggle("Refuerzo de poca luz", isOn: $model.lowLight)
                .font(.footnote)
            Toggle("Micrófono abierto sin espectadores", isOn: $model.micWithoutViewers)
                .font(.footnote)
        }
    }
}
