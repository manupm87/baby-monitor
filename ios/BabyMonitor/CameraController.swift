@preconcurrency import AVFoundation
import BabyMonitorKit
import os
import UIKit
import WebRTC

/// Modo cámara: captura, anuncio por Bonjour y una conexión WebRTC por espectador.
@Observable @MainActor
final class CameraController {
    /// La imagen. El sonido va aparte (el micrófono lo lleva WebRTC) y sigue aunque la imagen pare.
    enum Capture: Equatable {
        case starting
        case running
        /// Sin imagen: la app está en segundo plano o bloqueada, otra app tiene la cámara, calor…
        case stopped(String)
    }

    private(set) var capture: Capture = .starting
    /// Una llamada u otra app se ha quedado el micrófono: no llega nada a los espectadores.
    private(set) var microphoneInterrupted = false
    /// Lo que se ha pedido (aquí o desde un espectador) y lo que la cámara ha aplicado de verdad.
    private(set) var nightRequested = UserDefaults.standard.bool(forKey: CameraController.nightKey)
    private(set) var nightApplied = false
    private(set) var viewers = 0
    private(set) var position: AVCaptureDevice.Position = .back
    /// Un problema de la red o del anuncio, para el aviso bajo las píldoras.
    private(set) var networkProblem: String?
    /// Lo que suena en este móvil, pedido por un espectador.
    let lullaby = LullabyPlayer()
    /// La cámara ha visto el QR de otra cámara (sin espectadores propios): este móvil pasa a mirarla.
    var onScannedKey: ((HouseKey) -> Void)?

    let capturer: RTCCameraVideoCapturer
    private let house: HouseKey
    private let deviceID: String
    private let videoTrack: RTCVideoTrack
    private let audioTrack: RTCAudioTrack
    private let advertiser: CameraAdvertiser
    private var peers: [ObjectIdentifier: Viewer] = [:]
    private var beatTimer: Timer?
    private var observers: [NSObjectProtocol] = []
    private var running = false
    private var device: AVCaptureDevice?
    private let keepAlive = BackgroundKeepAlive()
    /// El último fotograma, para las fotos pequeñas que piden los espectadores.
    private let frames = FrameTap()
    private let scanner = AVCaptureMetadataOutput()
    private let scanDelegate = ScanDelegate()
    private static let nightKey = "bm.night"
    private static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "camera")

    /// Un espectador: su canal y, cuando ha saludado, su conexión WebRTC.
    private final class Viewer {
        let channel: ControlChannel
        var link: PeerLink?
        init(channel: ControlChannel) { self.channel = channel }
    }

    init(house: HouseKey, deviceID: String) {
        self.house = house
        self.deviceID = deviceID
        let factory = RTC.cameraFactory
        let source = factory.videoSource()
        capturer = RTCCameraVideoCapturer(delegate: source)
        videoTrack = factory.videoTrack(with: source, trackId: "video0")
        audioTrack = factory.audioTrack(with: factory.audioSource(with: RTC.microphoneConstraints), trackId: "audio0")
        advertiser = CameraAdvertiser(house: house)
        videoTrack.add(frames)
    }

    func start() {
        guard !running else { return }
        running = true
        UIApplication.shared.isIdleTimerDisabled = true
        observeCaptureSession()
        startCapture()

        advertiser.onState = { [weak self] state in
            guard let self else { return }
            switch state {
            case .advertising: networkProblem = nil
            case .duplicate: networkProblem = "Ya hay otra cámara emitiendo con el mismo QR."
            case let .failed(error): networkProblem = "No se puede anunciar la cámara en la wifi (\(error))."
            }
        }
        advertiser.onChannel = { [weak self] channel in self?.accept(channel) }
        lullaby.onChange = { [weak self] in self?.sendBeats() }
        advertiser.start()

        beatTimer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.checkCapture()
                self?.sendBeats()
            }
        }
    }

    func stop() {
        guard running else { return }
        running = false
        beatTimer?.invalidate()
        beatTimer = nil
        advertiser.stop()
        for viewer in peers.values {
            viewer.link?.close()
            viewer.channel.close(sayingBye: true)
        }
        peers = [:]
        viewers = 0
        observers.forEach(NotificationCenter.default.removeObserver)
        observers = []
        keepAlive.stop()
        lullaby.onChange = nil
        lullaby.stop()
        scanDelegate.onCode = nil
        capturer.captureSession.removeOutput(scanner)
        capturer.stopCapture()
        device = nil
        nightApplied = false
        UIApplication.shared.isIdleTimerDisabled = false
    }

    func flip() {
        position = position == .back ? .front : .back
        startCapture()
    }

    /// Gana la última pulsación, aquí o en cualquier espectador. Todos ven lo aplicado en el latido.
    func setNight(_ on: Bool) {
        nightRequested = on
        UserDefaults.standard.set(on, forKey: Self.nightKey)
        applyNight()
        sendBeats()
    }

    private func applyNight() {
        guard let device, capture == .running else {
            nightApplied = false
            return
        }
        let accepted = NightMode.apply(nightRequested, to: device)
        nightApplied = accepted && nightRequested
    }

    // MARK: Captura

    private func startCapture() {
        guard let device = RTCCameraVideoCapturer.captureDevices().first(where: { $0.position == position })
            ?? RTCCameraVideoCapturer.captureDevices().first,
            let format = Self.bestFormat(for: device)
        else {
            capture = .stopped("Este dispositivo no tiene cámara.")
            return
        }
        capture = .starting
        nightApplied = false
        let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
        Self.log.info("Formato: \(size.width, privacy: .public)×\(size.height, privacy: .public), binned \(format.isVideoBinned, privacy: .public), ISO máx \(format.maxISO, privacy: .public)")
        capturer.startCapture(with: device, format: format, fps: 30) { [weak self] error in
            DispatchQueue.main.async {
                guard let self else { return }
                Self.log.info("Cámara abierta: \(error == nil ? "sí" : "no", privacy: .public)")
                if let error {
                    self.capture = .stopped("No se pudo abrir la cámara: \(error.localizedDescription)")
                } else {
                    self.device = device
                    self.capture = .running
                    self.applyNight()
                    self.startScanning()
                }
                self.sendBeats()
            }
        }
    }

    /// Busca QR en la misma captura que se emite (no abre la cámara otra vez). Solo se usa sin
    /// espectadores: una cámara que vigila no cambia de modo porque pase un QR por delante.
    private func startScanning() {
        let session = capturer.captureSession
        if !session.outputs.contains(scanner) {
            session.beginConfiguration()
            if session.canAddOutput(scanner) { session.addOutput(scanner) }
            session.commitConfiguration()
        }
        guard scanner.availableMetadataObjectTypes.contains(.qr) else { return }
        scanner.metadataObjectTypes = [.qr]
        scanDelegate.onCode = { [weak self] code in
            MainActor.assumeIsolated {
                guard let self, self.running, self.viewers == 0, let key = PairingLink.key(from: code), key != self.house else { return }
                Self.log.info("QR de otra cámara: pasa a espectador")
                self.onScannedKey?(key)
            }
        }
        scanner.setMetadataObjectsDelegate(scanDelegate, queue: .main)
    }

    /// Las notificaciones de la captura pueden llegar en otro orden (al desbloquear llegan casi a la
    /// vez la vuelta al primer plano y el fin de la interrupción, y cada una vuelve a abrir la
    /// cámara). En cada latido se mira la sesión de verdad y se corrige lo que se dice.
    private func checkCapture() {
        let session = capturer.captureSession
        let working = session.isRunning && !session.isInterrupted
        switch capture {
        case .stopped where working && device != nil:
            Self.log.info("La captura funciona aunque constaba parada: se corrige")
            capture = .running
            applyNight()
        case .stopped where !working && UIApplication.shared.applicationState == .active && Self.cameraUsable:
            Self.log.info("Captura parada en primer plano: se vuelve a abrir")
            startCapture()
        case .running where !working && UIApplication.shared.applicationState == .active:
            Self.log.info("La sesión de captura se ha parado: se vuelve a abrir")
            startCapture()
        default:
            break
        }
    }

    /// Hay cámara y permiso para usarla: si no, reintentar no sirve de nada.
    private static var cameraUsable: Bool {
        AVCaptureDevice.authorizationStatus(for: .video) == .authorized && !RTCCameraVideoCapturer.captureDevices().isEmpty
    }

    /// 1920×1080 a 30 fps, de preferencia "binned" (junta píxeles vecinos: mucha más luz por píxel,
    /// lo que más se nota a oscuras). Si no hay, el más cercano a ese tamaño.
    private static func bestFormat(for device: AVCaptureDevice) -> AVCaptureDevice.Format? {
        let formats = RTCCameraVideoCapturer.supportedFormats(for: device).filter { format in
            format.videoSupportedFrameRateRanges.contains { $0.maxFrameRate >= 30 }
        }
        // "binned" solo cuenta desde 720p: nunca a cambio de una imagen diminuta.
        func binned(_ format: AVCaptureDevice.Format) -> Bool {
            format.isVideoBinned && CMVideoFormatDescriptionGetDimensions(format.formatDescription).height >= 720
        }
        return formats.min { a, b in
            if binned(a) != binned(b) { return binned(a) }
            return distance(a) < distance(b)
        }
    }

    private static func distance(_ format: AVCaptureDevice.Format) -> Int {
        let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
        return abs(Int(size.width) * Int(size.height) - 1920 * 1080)
    }

    /// Si la captura se interrumpe (llamada, otra app con la cámara, multitarea) o falla, se dice
    /// a los espectadores en el latido y se vuelve a abrir en cuanto se puede.
    private func observeCaptureSession() {
        let session = capturer.captureSession
        let center = NotificationCenter.default
        observers = [
            center.addObserver(forName: AVCaptureSession.wasInterruptedNotification, object: session, queue: .main) { [weak self] note in
                let code = note.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int
                Self.log.info("Captura interrumpida (\(code ?? -1, privacy: .public))")
                MainActor.assumeIsolated {
                    self?.capture = .stopped(Self.describe(code.flatMap(AVCaptureSession.InterruptionReason.init)))
                    self?.nightApplied = false
                    self?.sendBeats()
                }
            },
            center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
                let type = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap(AVAudioSession.InterruptionType.init)
                MainActor.assumeIsolated {
                    guard let self, let type else { return }
                    self.microphoneInterrupted = type == .began
                    self.sendBeats()
                }
            },
            center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.keepAlive.start() }
            },
            center.addObserver(forName: AVCaptureSession.interruptionEndedNotification, object: session, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.startCapture() }
            },
            center.addObserver(forName: AVCaptureSession.runtimeErrorNotification, object: session, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    self?.capture = .stopped("La cámara ha fallado; se vuelve a abrir.")
                    self?.sendBeats()
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self?.startCapture() }
                }
            },
            center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    guard let self, self.running else { return }
                    self.keepAlive.stop()
                    self.advertiser.ensureListening()
                    if self.capture != .running { self.startCapture() }
                }
            },
        ]
    }

    private static func describe(_ reason: AVCaptureSession.InterruptionReason?) -> String {
        switch reason {
        case .videoDeviceNotAvailableInBackground:
            "La cámara está en segundo plano o bloqueada"
        case .videoDeviceInUseByAnotherClient:
            "Otra app está usando la cámara"
        case .videoDeviceNotAvailableWithMultipleForegroundApps:
            "La cámara no está sola en pantalla"
        case .videoDeviceNotAvailableDueToSystemPressure:
            "La cámara se ha calentado demasiado"
        default:
            "Cámara interrumpida"
        }
    }

    // MARK: Espectadores

    private func accept(_ channel: ControlChannel) {
        guard running else {
            channel.close()
            return
        }
        let viewer = Viewer(channel: channel)
        let key = ObjectIdentifier(channel)
        peers[key] = viewer
        channel.onMessage = { [weak self] message in self?.handle(message, from: key) }
        channel.onClose = { [weak self] _ in self?.drop(key) }
        channel.start()
        channel.send(.hello(Hello(role: .camera, id: deviceID)))
    }

    private func handle(_ message: Message, from key: ObjectIdentifier) {
        guard let viewer = peers[key] else { return }
        switch message {
        case let .hello(hello):
            guard viewer.link == nil else { return }
            // Otra versión: se le contesta con nuestro `hola` (ya enviado) y se cierra; el espectador lo dice.
            guard hello.role == .viewer, hello.version == protocolVersion,
                  let link = PeerLink(channel: viewer.channel, factory: RTC.cameraFactory)
            else {
                viewer.channel.close(sayingBye: true)
                return
            }
            link.addTracks(video: videoTrack, audio: audioTrack)
            link.onIceState = { [weak self] state in
                if state == .failed { self?.peers[key]?.channel.close() }
            }
            link.onFailure = { [weak self] in self?.peers[key]?.channel.close() }
            viewer.link = link
            link.makeOffer()
            updateViewers()
            sendBeats()
        case let .answer(sdp):
            viewer.link?.acceptAnswer(sdp)
        case let .candidate(candidate):
            viewer.link?.addRemoteCandidate(candidate)
        case .bye:
            viewer.channel.close()
        case let .night(on):
            setNight(on)
        case .snapshot(nil):
            sendSnapshot(to: viewer.channel)
        case let .lullaby(id):
            // Un identificador desconocido (de una versión nueva) no para lo que suena.
            if let id, Lullaby(rawValue: id) == nil { return }
            lullaby.play(id.flatMap(Lullaby.init))
        case .offer, .beat, .snapshot, .unknown:
            break
        }
    }

    /// Una foto pequeña de lo que se ve ahora (sin imagen, nada: el espectador ya lo sabe por el latido).
    private func sendSnapshot(to channel: ControlChannel) {
        guard capture == .running, let frame = frames.latest else { return }
        Task {
            let jpeg = await Task.detached { FrameImage.jpeg(frame, maxSide: 480, quality: 0.6) }.value
            guard let jpeg else { return }
            channel.send(.snapshot(jpeg))
        }
    }

    private func drop(_ key: ObjectIdentifier) {
        peers.removeValue(forKey: key)?.link?.close()
        updateViewers()
        sendBeats()
    }

    private func updateViewers() {
        viewers = peers.values.filter { $0.link != nil }.count
    }

    private func sendBeats() {
        // Sin imagen pero con micrófono, sigue emitiendo: el espectador oye y avisa de que no hay imagen.
        // Sin micrófono, no llega nada: eso sí es dejar de emitir, y el espectador da la alarma.
        let reason: String? = if microphoneInterrupted {
            "Una llamada u otra app tiene el micrófono"
        } else if case let .stopped(why) = capture {
            why
        } else {
            nil
        }
        let beat = Beat(
            streaming: !microphoneInterrupted,
            video: capture == .running,
            viewers: viewers,
            night: nightApplied,
            reason: reason,
            lullaby: lullaby.playing?.rawValue
        )
        for viewer in peers.values where viewer.link != nil {
            viewer.channel.send(.beat(beat))
        }
    }
}

/// Recibe los QR que ve la cámara (en el hilo principal).
private final class ScanDelegate: NSObject, AVCaptureMetadataOutputObjectsDelegate {
    var onCode: ((String) -> Void)?

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject],
                        from connection: AVCaptureConnection) {
        for case let code as AVMetadataMachineReadableCodeObject in objects {
            if let value = code.stringValue { onCode?(value) }
        }
    }
}
