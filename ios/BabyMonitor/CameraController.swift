import AVFoundation
import BabyMonitorKit
import UIKit
import WebRTC

/// Modo cámara: captura, anuncio por Bonjour y una conexión WebRTC por espectador.
@Observable @MainActor
final class CameraController {
    enum Capture: Equatable {
        case starting
        case running
        case stopped(String)
    }

    private(set) var capture: Capture = .starting
    private(set) var viewers = 0
    private(set) var position: AVCaptureDevice.Position = .back
    /// Un problema de la red o del anuncio, para el aviso bajo las píldoras.
    private(set) var networkProblem: String?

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

    /// Un espectador: su canal y, cuando ha saludado, su conexión WebRTC.
    private final class Viewer {
        let channel: ControlChannel
        var link: PeerLink?
        init(channel: ControlChannel) { self.channel = channel }
    }

    init(house: HouseKey, deviceID: String) {
        self.house = house
        self.deviceID = deviceID
        let factory = RTC.factory
        let source = factory.videoSource()
        capturer = RTCCameraVideoCapturer(delegate: source)
        videoTrack = factory.videoTrack(with: source, trackId: "video0")
        audioTrack = factory.audioTrack(with: factory.audioSource(with: RTC.microphoneConstraints), trackId: "audio0")
        advertiser = CameraAdvertiser(house: house)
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
        advertiser.start()

        beatTimer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.sendBeats() }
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
        capturer.stopCapture()
        UIApplication.shared.isIdleTimerDisabled = false
    }

    func flip() {
        position = position == .back ? .front : .back
        startCapture()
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
        capturer.startCapture(with: device, format: format, fps: 30) { [weak self] error in
            DispatchQueue.main.async {
                guard let self else { return }
                self.capture = error.map { .stopped("No se pudo abrir la cámara: \($0.localizedDescription)") } ?? .running
                self.sendBeats()
            }
        }
    }

    /// El formato más cercano a 1280×720 que llegue a 30 fps.
    private static func bestFormat(for device: AVCaptureDevice) -> AVCaptureDevice.Format? {
        let formats = RTCCameraVideoCapturer.supportedFormats(for: device).filter { format in
            format.videoSupportedFrameRateRanges.contains { $0.maxFrameRate >= 30 }
        }
        return formats.min { distance($0) < distance($1) }
    }

    private static func distance(_ format: AVCaptureDevice.Format) -> Int {
        let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
        return abs(Int(size.width) * Int(size.height) - 1280 * 720)
    }

    /// Si la captura se interrumpe (llamada, otra app con la cámara, multitarea) o falla, se dice
    /// a los espectadores en el latido y se vuelve a abrir en cuanto se puede.
    private func observeCaptureSession() {
        let session = capturer.captureSession
        let center = NotificationCenter.default
        observers = [
            center.addObserver(forName: AVCaptureSession.wasInterruptedNotification, object: session, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    self?.capture = .stopped("Cámara interrumpida")
                    self?.sendBeats()
                }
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
                    self.advertiser.ensureListening()
                    if self.capture != .running { self.startCapture() }
                }
            },
        ]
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
                  let link = PeerLink(channel: viewer.channel)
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
        case .night:
            sendBeats()  // El modo noche llega en la siguiente fase; de momento se contesta con lo aplicado.
        case .offer, .beat, .unknown:
            break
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
        let reason: String? = if case let .stopped(why) = capture { why } else { nil }
        let beat = Beat(streaming: capture == .running, viewers: viewers, night: false, reason: reason)
        for viewer in peers.values where viewer.link != nil {
            viewer.channel.send(.beat(beat))
        }
    }
}
