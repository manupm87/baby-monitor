import AVFoundation
import Foundation
import WebRTC

// WebRTC solo en la wifi: sin servidores ICE, sin STUN, sin goteo de candidatos.
final class Rtc {
    static let noConstraints = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
    private static var sslReady = false
    private static var logger: RTCCallbackLogger?
    // Contra la inundación: el mismo mensaje dentro de 1 s no se repite; se cuenta.
    private static var lastMessage = ""
    private static var lastLoggedAt = Date.distantPast
    private static var repeats = 0
    private static var flushTimer: Timer?

    let factory: RTCPeerConnectionFactory

    // Se crea después de AudioSetup.camera() o AudioSetup.viewer().
    init() {
        if !Rtc.sslReady {
            RTCInitializeSSL()
            Rtc.sslReady = true
        }
        // Avisos y errores de la propia libwebrtc, al registro.
        if Rtc.logger == nil {
            RTCSetMinDebugLogLevel(.warning)
            let logger = RTCCallbackLogger()
            logger.severity = .warning
            logger.start { message in
                let text = message.trimmingCharacters(in: .whitespacesAndNewlines)
                DispatchQueue.main.async { Rtc.logWebRTC(text) }
            }
            Rtc.logger = logger
            Rtc.flushTimer = commonTimer(1) { Rtc.flushRepeats(force: false) }
        }
        factory = RTCPeerConnectionFactory(encoderFactory: RTCDefaultVideoEncoderFactory(),
                                           decoderFactory: RTCDefaultVideoDecoderFactory())
        Log.shared.add("WebRTC: fábrica creada")
    }

    // En el hilo principal.
    private static func logWebRTC(_ text: String) {
        let now = Date()
        if text == lastMessage && now.timeIntervalSince(lastLoggedAt) < 1 {
            repeats += 1
            return
        }
        flushRepeats(force: true)
        Log.shared.add("WebRTC: \(text)")
        lastMessage = text
        lastLoggedAt = now
    }

    // "(N repetidos)" cuando cambia el mensaje o pasa el segundo.
    private static func flushRepeats(force: Bool) {
        guard repeats > 0, force || Date().timeIntervalSince(lastLoggedAt) >= 1 else { return }
        Log.shared.add("WebRTC: (\(repeats) repetidos) \(lastMessage)")
        repeats = 0
        lastMessage = ""
    }

    func makePeerConnection(delegate: RTCPeerConnectionDelegate) -> RTCPeerConnection? {
        let config = RTCConfiguration()
        config.iceServers = []
        config.sdpSemantics = .unifiedPlan
        config.continualGatheringPolicy = .gatherOnce
        return factory.peerConnection(with: config, constraints: Rtc.noConstraints, delegate: delegate)
    }
}

// Llama una sola vez: al terminar la recogida de candidatos o a los 2 s, lo que llegue antes.
final class GatherWaiter {
    private var done = false
    private let tag: String
    private let action: () -> Void

    init(tag: String, timeout: TimeInterval = 2, action: @escaping () -> Void) {
        self.tag = tag
        self.action = action
        DispatchQueue.main.asyncAfter(deadline: .now() + timeout) { [weak self] in
            self?.fire("plazo de 2 s")
        }
    }

    func fire(_ why: String) {
        guard !done else { return }
        done = true
        Log.shared.add("[\(tag)] SDP listo para enviar (\(why))")
        action()
    }
}

// Parte común de los dos lados: apunta todos los estados en el registro.
class Peer: NSObject, RTCPeerConnectionDelegate {
    let tag: String
    // Lado dentro de un mismo tag (el par del micrófono: "envía" / "recibe").
    var subtag: String?
    var pc: RTCPeerConnection?
    var onIceState: ((RTCIceConnectionState) -> Void)?
    var onDataChannel: ((RTCDataChannel) -> Void)?
    private var waiter: GatherWaiter?
    private var closed = false

    init(tag: String) {
        self.tag = tag
        super.init()
    }

    func log(_ text: String) {
        Log.shared.add("[\(tag)] \(subtag.map { "\($0): " } ?? "")\(text)")
    }

    func whenGathered(_ action: @escaping () -> Void) {
        let waiter = GatherWaiter(tag: tag, action: action)
        self.waiter = waiter
        if pc?.iceGatheringState == .complete {
            waiter.fire("recogida ya completa")
        }
    }

    func logCandidates(_ label: String, _ sdp: String) {
        let lines = sdp.components(separatedBy: .newlines).filter { $0.hasPrefix("a=candidate") }
        log("\(label): \(lines.count) candidatos")
        for line in lines {
            log("  \(line)")
        }
    }

    // Par elegido según statistics: tipo, dirección y puerto de cada lado.
    func logSelectedPair() {
        guard let pc else { return }
        pc.statistics { [weak self] report in
            guard let self else { return }
            let stats = report.statistics
            func text(_ value: NSObject?) -> String {
                guard let value else { return "?" }
                return "\(value)"
            }
            var pairId: String?
            for stat in stats.values where stat.type == "transport" {
                if let id = stat.values["selectedCandidatePairId"] as? String { pairId = id }
            }
            if pairId == nil {
                pairId = stats.values.first(where: { stat in
                    stat.type == "candidate-pair"
                        && (stat.values["nominated"] as? NSNumber)?.boolValue == true
                        && (stat.values["state"] as? String) == "succeeded"
                })?.id
            }
            guard let pairId, let pair = stats[pairId] else {
                DispatchQueue.main.async { self.log("par elegido: no aparece en statistics") }
                return
            }
            func side(_ key: String) -> String {
                guard let id = pair.values[key] as? String, let candidate = stats[id] else { return "?" }
                let v = candidate.values
                return "\(text(v["candidateType"])) \(text(v["address"] ?? v["ip"])):\(text(v["port"])) \(text(v["protocol"])) red=\(text(v["networkType"]))"
            }
            let summary = "par elegido: local \(side("localCandidateId")) / remoto \(side("remoteCandidateId")) rtt=\(text(pair.values["currentRoundTripTime"]))"
            DispatchQueue.main.async { self.log(summary) }
        }
    }

    func closePeer(_ why: String) {
        guard !closed else { return }
        closed = true
        log("cierra la conexión WebRTC: \(why)")
        pc?.close()
    }

    // MARK: RTCPeerConnectionDelegate

    func peerConnection(_ peerConnection: RTCPeerConnection, didChange stateChanged: RTCSignalingState) {
        DispatchQueue.main.async { self.log("señalización: \(signalingName(stateChanged))") }
    }

    func peerConnection(_ peerConnection: RTCPeerConnection, didAdd stream: RTCMediaStream) {
        DispatchQueue.main.async { self.log("flujo añadido \(stream.streamId)") }
    }

    func peerConnection(_ peerConnection: RTCPeerConnection, didRemove stream: RTCMediaStream) {
        DispatchQueue.main.async { self.log("flujo quitado \(stream.streamId)") }
    }

    func peerConnectionShouldNegotiate(_ peerConnection: RTCPeerConnection) {}

    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceConnectionState) {
        DispatchQueue.main.async {
            self.log("ICE: \(iceName(newState))")
            if newState == .connected || newState == .completed {
                DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.logSelectedPair() }
            }
            self.onIceState?(newState)
        }
    }

    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceGatheringState) {
        DispatchQueue.main.async {
            self.log("recogida de candidatos: \(gatheringName(newState))")
            if newState == .complete { self.waiter?.fire("recogida completa") }
        }
    }

    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCPeerConnectionState) {
        DispatchQueue.main.async { self.log("conexión: \(connectionName(newState))") }
    }

    func peerConnection(_ peerConnection: RTCPeerConnection, didGenerate candidate: RTCIceCandidate) {}

    func peerConnection(_ peerConnection: RTCPeerConnection, didRemove candidates: [RTCIceCandidate]) {}

    func peerConnection(_ peerConnection: RTCPeerConnection, didOpen dataChannel: RTCDataChannel) {
        DispatchQueue.main.async {
            self.log("canal de datos recibido: \(dataChannel.label)")
            self.onDataChannel?(dataChannel)
        }
    }
}

func iceName(_ state: RTCIceConnectionState) -> String {
    switch state {
    case .new: return "new"
    case .checking: return "checking"
    case .connected: return "connected"
    case .completed: return "completed"
    case .failed: return "failed"
    case .disconnected: return "disconnected"
    case .closed: return "closed"
    default: return "otro(\(state.rawValue))"
    }
}

func gatheringName(_ state: RTCIceGatheringState) -> String {
    switch state {
    case .new: return "new"
    case .gathering: return "gathering"
    case .complete: return "complete"
    default: return "otro(\(state.rawValue))"
    }
}

func connectionName(_ state: RTCPeerConnectionState) -> String {
    switch state {
    case .new: return "new"
    case .connecting: return "connecting"
    case .connected: return "connected"
    case .disconnected: return "disconnected"
    case .failed: return "failed"
    case .closed: return "closed"
    default: return "otro(\(state.rawValue))"
    }
}

func signalingName(_ state: RTCSignalingState) -> String {
    switch state {
    case .stable: return "stable"
    case .haveLocalOffer: return "have-local-offer"
    case .haveRemoteOffer: return "have-remote-offer"
    case .closed: return "closed"
    default: return "otro(\(state.rawValue))"
    }
}

func channelName(_ state: RTCDataChannelState) -> String {
    switch state {
    case .connecting: return "connecting"
    case .open: return "open"
    case .closing: return "closing"
    case .closed: return "closed"
    default: return "otro(\(state.rawValue))"
    }
}

// Cuenta los fotogramas que salen de la cámara (fps reales) y los pasa a la fuente de vídeo.
final class FrameCounter: NSObject, RTCVideoCapturerDelegate {
    private let source: RTCVideoSource
    private let lock = NSLock()
    private var count = 0

    init(source: RTCVideoSource) {
        self.source = source
        super.init()
    }

    var total: Int {
        lock.lock()
        defer { lock.unlock() }
        return count
    }

    func capturer(_ capturer: RTCVideoCapturer, didCapture frame: RTCVideoFrame) {
        lock.lock()
        count += 1
        lock.unlock()
        source.capturer(capturer, didCapture: frame)
    }
}

// Lo que emite la cámara: un capturador, una pista de vídeo y una de sonido para todos.
final class CameraMedia {
    let videoSource: RTCVideoSource
    let videoTrack: RTCVideoTrack
    let audioTrack: RTCAudioTrack
    let counter: FrameCounter
    let capturer: RTCCameraVideoCapturer
    private(set) var device: AVCaptureDevice?

    init(rtc: Rtc) {
        videoSource = rtc.factory.videoSource()
        counter = FrameCounter(source: videoSource)
        capturer = RTCCameraVideoCapturer(delegate: counter)
        videoTrack = rtc.factory.videoTrack(with: videoSource, trackId: "video0")
        let audioSource = rtc.factory.audioSource(with: Rtc.noConstraints)
        audioTrack = rtc.factory.audioTrack(with: audioSource, trackId: "audio0")
    }

    // Arranca (o cambia de lente) en 1280×720 a los fps pedidos, dentro de lo que admite el formato.
    func start(device: AVCaptureDevice, fps: Int, completion: @escaping () -> Void) {
        let begin = {
            guard let format = Exposure.captureFormat(for: device) else {
                Log.shared.add("Cámara: \(device.localizedName) no tiene formatos")
                return
            }
            let ranges = format.videoSupportedFrameRateRanges
            let minFps = Int((ranges.map(\.minFrameRate).min() ?? 1).rounded(.up))
            let maxFps = Int((ranges.map(\.maxFrameRate).max() ?? 30).rounded(.down))
            let startFps = max(minFps, min(maxFps, fps))
            let dims = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
            Log.shared.add("Cámara: arranca \(device.localizedName) \(dims.width)x\(dims.height) a \(startFps) fps")
            self.capturer.startCapture(with: device, format: format, fps: startFps) { error in
                DispatchQueue.main.async {
                    if let error {
                        Log.shared.add("Cámara: error al arrancar la captura: \(error)")
                        return
                    }
                    self.device = device
                    completion()
                }
            }
        }
        if self.device != nil {
            capturer.stopCapture {
                DispatchQueue.main.async(execute: begin)
            }
        } else {
            begin()
        }
    }
}

// Un espectador visto desde la cámara: su conexión TCP y su RTCPeerConnection.
final class CameraPeer: Peer, RTCDataChannelDelegate {
    let link: LineConnection
    var onGone: (() -> Void)?
    private var channel: RTCDataChannel?
    private var beatTimer: Timer?
    private var gone = false

    init(number: Int, link: LineConnection) {
        self.link = link
        super.init(tag: "espectador \(number)")
    }

    func start(rtc: Rtc, media: CameraMedia) {
        guard let pc = rtc.makePeerConnection(delegate: self) else {
            log("no se pudo crear RTCPeerConnection")
            leave("sin RTCPeerConnection")
            return
        }
        self.pc = pc

        // Solo envía: vídeo y sonido.
        let videoInit = RTCRtpTransceiverInit()
        videoInit.direction = .sendOnly
        videoInit.streamIds = ["camara"]
        _ = pc.addTransceiver(with: media.videoTrack, init: videoInit)
        let audioInit = RTCRtpTransceiverInit()
        audioInit.direction = .sendOnly
        audioInit.streamIds = ["camara"]
        _ = pc.addTransceiver(with: media.audioTrack, init: audioInit)

        let channelConfig = RTCDataChannelConfiguration()
        channel = pc.dataChannel(forLabel: "control", configuration: channelConfig)
        channel?.delegate = self

        onIceState = { [weak self] state in
            if state == .failed || state == .closed { self?.leave("ICE \(iceName(state))") }
        }
        link.onMessage = { [weak self] message in
            guard let self, message.type == "answer" else { return }
            self.logCandidates("respuesta recibida", message.sdp)
            pc.setRemoteDescription(RTCSessionDescription(type: .answer, sdp: message.sdp)) { error in
                DispatchQueue.main.async {
                    if let error { self.log("error con la respuesta: \(error)") } else { self.log("respuesta aplicada") }
                }
            }
        }
        link.onClose = { [weak self] why in
            self?.leave("TCP: \(why)")
        }

        pc.offer(for: Rtc.noConstraints) { [weak self] sdp, error in
            guard let self else { return }
            guard let sdp else {
                DispatchQueue.main.async { self.log("error al crear la oferta: \(String(describing: error))") }
                return
            }
            pc.setLocalDescription(sdp) { error in
                DispatchQueue.main.async {
                    if let error {
                        self.log("error al aplicar la oferta: \(error)")
                        return
                    }
                    self.whenGathered {
                        let full = pc.localDescription?.sdp ?? sdp.sdp
                        self.logCandidates("oferta enviada", full)
                        self.link.send(SignalMessage(type: "offer", sdp: full))
                    }
                }
            }
        }
    }

    // Latido cada 2 s por el canal "control".
    private func startBeats() {
        beatTimer?.invalidate()
        beatTimer = commonTimer(2) { [weak self] in
            guard let channel = self?.channel, channel.readyState == .open else { return }
            let data = Data("{\"t\":\"latido\"}".utf8)
            channel.sendData(RTCDataBuffer(data: data, isBinary: false))
        }
    }

    func leave(_ why: String) {
        guard !gone else { return }
        gone = true
        beatTimer?.invalidate()
        beatTimer = nil
        log("sale: \(why)")
        closePeer(why)
        // Rompe los ciclos enlace ↔ espectador para que no quede vivo.
        link.onReady = nil
        link.onMessage = nil
        link.close()
        onIceState = nil
        let gone = onGone
        onGone = nil
        gone?()
    }

    func dataChannelDidChangeState(_ dataChannel: RTCDataChannel) {
        DispatchQueue.main.async {
            self.log("canal control: \(channelName(dataChannel.readyState))")
            if dataChannel.readyState == .open { self.startBeats() }
        }
    }

    func dataChannel(_ dataChannel: RTCDataChannel, didReceiveMessageWith buffer: RTCDataBuffer) {}
}

// La cámara vista desde el espectador: solo recibe.
final class ViewerPeer: Peer, RTCDataChannelDelegate {
    var onBeat: (() -> Void)?
    var onVideoTrack: ((RTCVideoTrack) -> Void)?
    private var channel: RTCDataChannel?

    func answer(offer: String, rtc: Rtc, send: @escaping (String) -> Void) {
        guard let pc = rtc.makePeerConnection(delegate: self) else {
            log("no se pudo crear RTCPeerConnection")
            return
        }
        self.pc = pc
        onDataChannel = { [weak self] channel in
            self?.channel = channel
            channel.delegate = self
        }
        logCandidates("oferta recibida", offer)
        pc.setRemoteDescription(RTCSessionDescription(type: .offer, sdp: offer)) { [weak self] error in
            guard let self else { return }
            if let error {
                DispatchQueue.main.async { self.log("error con la oferta: \(error)") }
                return
            }
            DispatchQueue.main.async {
                for transceiver in pc.transceivers where transceiver.mediaType == .video {
                    if let track = transceiver.receiver.track as? RTCVideoTrack {
                        self.log("pista de vídeo recibida")
                        self.onVideoTrack?(track)
                    }
                }
            }
            pc.answer(for: Rtc.noConstraints) { answer, error in
                guard let answer else {
                    DispatchQueue.main.async { self.log("error al crear la respuesta: \(String(describing: error))") }
                    return
                }
                pc.setLocalDescription(answer) { error in
                    DispatchQueue.main.async {
                        if let error {
                            self.log("error al aplicar la respuesta: \(error)")
                            return
                        }
                        self.whenGathered {
                            let full = pc.localDescription?.sdp ?? answer.sdp
                            self.logCandidates("respuesta enviada", full)
                            send(full)
                        }
                    }
                }
            }
        }
    }

    func dataChannelDidChangeState(_ dataChannel: RTCDataChannel) {
        DispatchQueue.main.async { self.log("canal control: \(channelName(dataChannel.readyState))") }
    }

    // Lo que llega de verdad: muestras de sonido (y ocultadas) y fotogramas decodificados.
    func logInboundStats() {
        guard let pc else { return }
        pc.statistics { [weak self] report in
            var parts: [String] = []
            for stat in report.statistics.values where stat.type == "inbound-rtp" {
                let v = stat.values
                let kind = (v["kind"] as? String) ?? (v["mediaType"] as? String) ?? "?"
                if kind == "audio" {
                    parts.append("sonido muestras=\(statText(v["totalSamplesReceived"])) ocultadas=\(statText(v["concealedSamples"])) nivel=\(statText(v["audioLevel"]))")
                } else if kind == "video" {
                    parts.append("vídeo decodificados=\(statText(v["framesDecoded"])) fps=\(statText(v["framesPerSecond"]))")
                }
            }
            let line = parts.isEmpty ? "sin inbound-rtp" : parts.joined(separator: "; ")
            DispatchQueue.main.async { self?.log("recibido: \(line)") }
        }
    }

    func dataChannel(_ dataChannel: RTCDataChannel, didReceiveMessageWith buffer: RTCDataBuffer) {
        let text = String(decoding: buffer.data, as: UTF8.self)
        DispatchQueue.main.async {
            if text.contains("latido") { self.onBeat?() } else { self.log("mensaje: \(text)") }
        }
    }
}

func statText(_ value: NSObject?) -> String {
    guard let value else { return "?" }
    return "\(value)"
}

// Micrófono abierto sin espectadores (prueba 3.2): un par de RTCPeerConnection dentro de la propia
// app, con la oferta y la respuesta aplicadas aquí mismo (sin señalización por la red), que lleva
// la pista de sonido local. Así el módulo de sonido de WebRTC sigue grabando aunque no haya nadie
// mirando, sin un segundo cliente de sonido que se pelee por la sesión. En el lado que recibe la
// pista está desactivada y su volumen a 0: libwebrtc pone a 0 el volumen de salida de un receptor
// de sonido cuya pista está desactivada, así que no suena por el altavoz.
final class MicKeeper {
    private let rtc: Rtc
    private let media: CameraMedia
    private var sender: Peer?
    private var receiver: Peer?
    private var active = false
    private var generation = 0

    init(rtc: Rtc, media: CameraMedia) {
        self.rtc = rtc
        self.media = media
    }

    var status: String {
        guard active else { return "apagado" }
        guard let pc = sender?.pc else { return "sin par" }
        return "ICE \(iceName(pc.iceConnectionState))"
    }

    func start() {
        guard !active else { return }
        active = true
        Log.shared.add("[micrófono] se abre el par interno")
        build()
    }

    func stop() {
        guard active else { return }
        active = false
        Log.shared.add("[micrófono] se cierra el par interno")
        teardownPair()
    }

    private func teardownPair() {
        generation += 1
        sender?.onIceState = nil
        receiver?.onIceState = nil
        sender?.pc?.close()
        receiver?.pc?.close()
        sender = nil
        receiver = nil
    }

    private func build() {
        let gen = generation
        let sender = Peer(tag: "micrófono")
        sender.subtag = "envía"
        let receiver = Peer(tag: "micrófono")
        receiver.subtag = "recibe"
        guard let spc = rtc.makePeerConnection(delegate: sender),
              let rpc = rtc.makePeerConnection(delegate: receiver) else {
            Log.shared.add("[micrófono] no se pudo crear el par")
            return
        }
        sender.pc = spc
        receiver.pc = rpc
        self.sender = sender
        self.receiver = receiver

        let audioInit = RTCRtpTransceiverInit()
        audioInit.direction = .sendOnly
        audioInit.streamIds = ["microfono"]
        _ = spc.addTransceiver(with: media.audioTrack, init: audioInit)

        // Si el par se cae, se rehace a los 3 s.
        let onIce: (RTCIceConnectionState) -> Void = { [weak self] state in
            guard state == .failed || state == .closed else { return }
            self?.retry("el par se cae (ICE \(iceName(state)))", gen: gen)
        }
        sender.onIceState = onIce
        receiver.onIceState = onIce
        // Si a los 10 s sigue en new/checking, sin conectar ni fallar, también se rehace.
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in
            guard let self, let state = self.sender?.pc?.iceConnectionState,
                  state == .new || state == .checking else { return }
            self.retry("ICE sigue en \(iceName(state)) a los 10 s", gen: gen)
        }

        func fail(_ text: String) {
            DispatchQueue.main.async { Log.shared.add("[micrófono] \(text)") }
        }

        spc.offer(for: Rtc.noConstraints) { offer, error in
            guard let offer else { return fail("error en la oferta: \(String(describing: error))") }
            spc.setLocalDescription(offer) { error in
                if let error { return fail("error al aplicar la oferta: \(error)") }
                DispatchQueue.main.async {
                    sender.whenGathered {
                        guard gen == self.generation else { return }
                        let offerSdp = spc.localDescription?.sdp ?? offer.sdp
                        sender.logCandidates("oferta interna", offerSdp)
                        rpc.setRemoteDescription(RTCSessionDescription(type: .offer, sdp: offerSdp)) { error in
                            if let error { return fail("error con la oferta interna: \(error)") }
                            DispatchQueue.main.async { self.silence(rpc, receiver) }
                            rpc.answer(for: Rtc.noConstraints) { answer, error in
                                guard let answer else { return fail("error en la respuesta: \(String(describing: error))") }
                                rpc.setLocalDescription(answer) { error in
                                    if let error { return fail("error al aplicar la respuesta: \(error)") }
                                    DispatchQueue.main.async {
                                        receiver.whenGathered {
                                            guard gen == self.generation else { return }
                                            let answerSdp = rpc.localDescription?.sdp ?? answer.sdp
                                            receiver.logCandidates("respuesta interna", answerSdp)
                                            spc.setRemoteDescription(RTCSessionDescription(type: .answer, sdp: answerSdp)) { error in
                                                if let error { return fail("error con la respuesta interna: \(error)") }
                                                fail("par interno negociado")
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    private func retry(_ why: String, gen: Int) {
        guard active, gen == generation else { return }
        Log.shared.add("[micrófono] \(why); se rehace en 3 s")
        teardownPair()
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
            guard let self, self.active else { return }
            self.build()
        }
    }

    // El lado que recibe no debe sonar nunca: pista desactivada y volumen 0.
    private func silence(_ pc: RTCPeerConnection, _ peer: Peer) {
        for transceiver in pc.transceivers where transceiver.mediaType == .audio {
            if let track = transceiver.receiver.track as? RTCAudioTrack {
                track.isEnabled = false
                track.source.volume = 0
                peer.log("pista recibida silenciada: activa=\(track.isEnabled) volumen=\(track.source.volume)")
            } else {
                peer.log("sin pista de sonido que silenciar")
            }
        }
    }
}
