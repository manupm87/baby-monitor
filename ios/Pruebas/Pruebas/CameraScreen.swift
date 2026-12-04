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

    static let fpsOptions = [15, 10, 5, 3]
    static let durationOptions: [Int?] = [nil, 30, 15, 8, 5, 3] // denominador: 1/30 s…; nil = auto
    static let isoOptions: [Float?] = [nil, 0.25, 0.5, 0.75, 1.0] // parte del rango; nil = auto

    private var rtc: Rtc?
    private var media: CameraMedia?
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
        media.start(device: first, fps: fps) { [weak self] in
            self?.applyExposure()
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

        timers.append(Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            self?.everySecond()
        })
        timers.append(Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in
            self?.everyMinute()
        })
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
        link.onReady = {
            peer.start(rtc: rtc, media: media)
        }
        link.onClose = { why in
            peer.leave("TCP antes de empezar: \(why)")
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
            self?.applyExposure()
            self?.applyLowLight()
        }
        touched()
    }

    private func applyExposure() {
        guard let device = media?.device else { return }
        let duration = Self.durationOptions[durationIndex].map { CMTimeMake(value: 1, timescale: Int32($0)) }
        let format = device.activeFormat
        let iso = Self.isoOptions[isoIndex].map { format.minISO + $0 * (format.maxISO - format.minISO) }
        Exposure.apply(device: device, fps: fps, duration: duration, iso: iso)
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
            guard let self else { return }
            Log.shared.add("Exposición: fps reales medidos \(String(format: "%.1f", self.measuredFps))")
        }
        touched()
    }

    private func applyLowLight() {
        guard let device = media?.device else { return }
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
        observers.append(center.addObserver(forName: AVCaptureSession.interruptionEndedNotification, object: session, queue: .main) { _ in
            Log.shared.add("Captura: termina la interrupción")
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
        Log.shared.add("Noche: temperatura \(thermalName(ProcessInfo.processInfo.thermalState)), batería \(level) \(batteryName(device.batteryState)), fps reales \(String(format: "%.1f", fpsMinute)), espectadores \(peers.count)")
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
                        ForEach(model.addresses, id: \.self) { Text($0) }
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
        }
    }
}
