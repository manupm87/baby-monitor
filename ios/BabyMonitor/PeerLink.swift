import AVFoundation
import BabyMonitorKit
import os
import WebRTC

enum RTC {
    /// La fábrica de la cámara. Antes de crearla se fija la sesión de audio: grabar y
    /// reproducir, por el altavoz (no por el auricular de las llamadas).
    static let cameraFactory: RTCPeerConnectionFactory = {
        RTCInitializeSSL()
        let audio = RTCAudioSessionConfiguration.webRTC()
        audio.category = AVAudioSession.Category.playAndRecord.rawValue
        audio.mode = AVAudioSession.Mode.videoChat.rawValue
        audio.categoryOptions = [.defaultToSpeaker, .allowBluetoothA2DP]
        RTCAudioSessionConfiguration.setWebRTC(audio)
        return RTCPeerConnectionFactory(
            encoderFactory: RTCDefaultVideoEncoderFactory(),
            decoderFactory: RTCDefaultVideoDecoderFactory()
        )
    }()

    /// La fábrica del espectador: su sonido solo reproduce (`PlaybackAudioDevice`).
    static let viewerFactory: RTCPeerConnectionFactory = {
        RTCInitializeSSL()
        return RTCPeerConnectionFactory(
            encoderFactory: RTCDefaultVideoEncoderFactory(),
            decoderFactory: RTCDefaultVideoDecoderFactory(),
            audioDevice: PlaybackAudioDevice()
        )
    }()

    /// Sin servidores ICE (ni STUN ni TURN), sin candidatos TCP y sin datos móviles.
    static func configuration() -> RTCConfiguration {
        let config = RTCConfiguration()
        config.iceServers = []
        config.sdpSemantics = .unifiedPlan
        config.continualGatheringPolicy = .gatherContinually
        config.tcpCandidatePolicy = .disabled
        config.candidateNetworkPolicy = .lowCost
        return config
    }

    /// Tope de vídeo: 1080p limpio, también con el ruido de la poca luz.
    static let maxVideoBitrate = 6_000_000

    static let constraints = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)

    /// El micrófono de la cámara sin supresión de ruido: los sonidos flojos de la habitación
    /// (respirar, un quejido) importan. Sin cancelación de eco, porque la cámara no reproduce nada.
    /// El control de ganancia se deja, para que lo flojo se oiga.
    static let microphoneConstraints = RTCMediaConstraints(
        mandatoryConstraints: [
            "googNoiseSuppression": "false",
            "googEchoCancellation": "false",
            "googHighpassFilter": "false",
        ],
        optionalConstraints: nil
    )
}

/// Una conexión WebRTC con el otro lado de un canal de control.
/// Envía por el canal sus candidatos y solo acepta los del otro si son de la red local.
/// Todo se usa desde el hilo principal; las llamadas de WebRTC se pasan a él.
final class PeerLink: NSObject, RTCPeerConnectionDelegate {
    private static let log = Logger(subsystem: "com.manupm87.babymonitor", category: "webrtc")
    let connection: RTCPeerConnection
    private let channel: ControlChannel
    private var pendingCandidates: [RTCIceCandidate] = []
    private var hasRemoteDescription = false
    private var closed = false

    var onIceState: ((RTCIceConnectionState) -> Void)?
    /// La negociación ha fallado: quien la usa cierra el canal y se vuelve a empezar.
    var onFailure: (() -> Void)?
    var onRemoteVideo: ((RTCVideoTrack) -> Void)?
    /// Candidatos descartados por no ser de la red local (para el diagnóstico).
    private(set) var rejectedCandidates = 0

    init?(channel: ControlChannel, factory: RTCPeerConnectionFactory) {
        self.channel = channel
        let placeholder = factory.peerConnection(with: RTC.configuration(), constraints: RTC.constraints, delegate: nil)
        guard let placeholder else { return nil }
        connection = placeholder
        super.init()
        connection.delegate = self
    }

    // MARK: Cámara

    func addTracks(video: RTCVideoTrack, audio: RTCAudioTrack) {
        connection.add(video, streamIds: ["camara"])
        connection.add(audio, streamIds: ["camara"])
        for transceiver in connection.transceivers {
            var error: NSError?
            transceiver.setDirection(.sendOnly, error: &error)
        }
    }

    /// En la wifi de casa sobra ancho de banda: mucha más tasa de la que WebRTC supone, y si aún así
    /// falta, que baje fotogramas antes que resolución (una imagen oscura y pequeña es puro ruido).
    private func tuneVideoSender() {
        for sender in connection.senders where sender.track?.kind == kRTCMediaStreamTrackKindVideo {
            let parameters = sender.parameters
            for encoding in parameters.encodings {
                encoding.maxBitrateBps = NSNumber(value: RTC.maxVideoBitrate)
            }
            parameters.degradationPreference = NSNumber(value: RTCDegradationPreference.maintainResolution.rawValue)
            sender.parameters = parameters
        }
    }

    func makeOffer() {
        connection.offer(for: RTC.constraints) { [weak self] description, error in
            guard let self else { return }
            guard let description, error == nil else { return fail() }
            connection.setLocalDescription(description) { error in
                guard error == nil else { return self.fail() }
                self.tuneVideoSender()
                DispatchQueue.main.async { self.channel.send(.offer(sdp: description.sdp)) }
            }
        }
    }

    func acceptAnswer(_ sdp: String) {
        let description = RTCSessionDescription(type: .answer, sdp: LocalNetwork.filterSDP(sdp))
        connection.setRemoteDescription(description) { [weak self] error in
            guard let self else { return }
            guard error == nil else { return fail() }
            DispatchQueue.main.async { self.remoteDescriptionSet() }
        }
    }

    private func fail() {
        Self.log.error("Falla la negociación")
        DispatchQueue.main.async { [weak self] in
            guard let self, !closed else { return }
            onFailure?()
        }
    }

    // MARK: Espectador

    func acceptOffer(_ sdp: String) {
        let offer = RTCSessionDescription(type: .offer, sdp: LocalNetwork.filterSDP(sdp))
        connection.setRemoteDescription(offer) { [weak self] error in
            guard let self else { return }
            guard error == nil else { return fail() }
            DispatchQueue.main.async { self.remoteDescriptionSet() }
            connection.answer(for: RTC.constraints) { description, error in
                guard let description, error == nil else { return self.fail() }
                self.connection.setLocalDescription(description) { error in
                    guard error == nil else { return self.fail() }
                    DispatchQueue.main.async {
                        self.channel.send(.answer(sdp: description.sdp))
                        self.announceRemoteVideo()
                    }
                }
            }
        }
    }

    private func announceRemoteVideo() {
        for transceiver in connection.transceivers where transceiver.mediaType == .video {
            if let track = transceiver.receiver.track as? RTCVideoTrack { onRemoteVideo?(track) }
        }
    }

    // MARK: Los dos

    func addRemoteCandidate(_ candidate: Candidate) {
        guard LocalNetwork.isAllowedCandidate(candidate.sdp) else {
            rejectedCandidates += 1
            return
        }
        let ice = RTCIceCandidate(sdp: candidate.sdp, sdpMLineIndex: candidate.sdpMLineIndex, sdpMid: candidate.sdpMid)
        if hasRemoteDescription {
            connection.add(ice) { _ in }
        } else {
            pendingCandidates.append(ice)
        }
    }

    private func remoteDescriptionSet() {
        hasRemoteDescription = true
        pendingCandidates.forEach { connection.add($0) { _ in } }
        pendingCandidates = []
    }

    func close() {
        guard !closed else { return }
        closed = true
        onIceState = nil
        onRemoteVideo = nil
        onFailure = nil
        connection.delegate = nil
        connection.close()
    }

    // MARK: RTCPeerConnectionDelegate (llega en el hilo de señalización de WebRTC)

    func peerConnection(_ peerConnection: RTCPeerConnection, didGenerate candidate: RTCIceCandidate) {
        guard LocalNetwork.isAllowedCandidate(candidate.sdp) else { return }
        let message = Candidate(sdp: candidate.sdp, sdpMid: candidate.sdpMid, sdpMLineIndex: candidate.sdpMLineIndex)
        DispatchQueue.main.async { [weak self] in
            guard let self, !closed else { return }
            channel.send(.candidate(message))
        }
    }

    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceConnectionState) {
        Self.log.info("ICE: \(newState.rawValue, privacy: .public)")
        DispatchQueue.main.async { [weak self] in self?.onIceState?(newState) }
    }

    func peerConnection(_ peerConnection: RTCPeerConnection, didStartReceivingOn transceiver: RTCRtpTransceiver) {
        Self.log.info("Empieza a llegar \(transceiver.mediaType == .video ? "vídeo" : "sonido", privacy: .public)")
        guard transceiver.mediaType == .video, let track = transceiver.receiver.track as? RTCVideoTrack else { return }
        DispatchQueue.main.async { [weak self] in self?.onRemoteVideo?(track) }
    }

    func peerConnection(_ peerConnection: RTCPeerConnection, didChange stateChanged: RTCSignalingState) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didAdd stream: RTCMediaStream) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didRemove stream: RTCMediaStream) {}
    func peerConnectionShouldNegotiate(_ peerConnection: RTCPeerConnection) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceGatheringState) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didRemove candidates: [RTCIceCandidate]) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didOpen dataChannel: RTCDataChannel) {}
}
