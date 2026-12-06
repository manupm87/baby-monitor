import AVFoundation
import BabyMonitorKit
import os
import WebRTC

enum RTC {
    /// The camera's factory. Before creating it, the audio session is set up: record and play,
    /// through the speaker (not the earpiece used for calls).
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

    /// Activates the camera's audio session (WebRTC's) even with no viewers: for the silence that
    /// keeps it alive in the background and for the lullabies.
    static func activateCameraAudio() {
        let session = RTCAudioSession.sharedInstance()
        session.lockForConfiguration()
        try? session.setConfiguration(RTCAudioSessionConfiguration.webRTC(), active: true)
        session.unlockForConfiguration()
    }

    /// The viewer's factory: its audio is `ViewerAudioDevice` (it plays, and uses the microphone only while talking).
    static let viewerFactory: RTCPeerConnectionFactory = {
        RTCInitializeSSL()
        return RTCPeerConnectionFactory(
            encoderFactory: RTCDefaultVideoEncoderFactory(),
            decoderFactory: RTCDefaultVideoDecoderFactory(),
            audioDevice: ViewerAudioDevice.shared
        )
    }()

    /// No ICE servers (neither STUN nor TURN), no TCP candidates and no cellular data.
    static func configuration() -> RTCConfiguration {
        let config = RTCConfiguration()
        config.iceServers = []
        config.sdpSemantics = .unifiedPlan
        config.continualGatheringPolicy = .gatherContinually
        config.tcpCandidatePolicy = .disabled
        config.candidateNetworkPolicy = .lowCost
        return config
    }

    /// Video cap: clean 1080p, even with low-light noise.
    static let maxVideoBitrate = 6_000_000

    static let constraints = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)

    /// The camera's microphone without noise suppression: quiet sounds in the room (breathing, a
    /// whimper) matter. No echo cancellation: it's good to hear what plays on the camera (a lullaby,
    /// a viewer's voice), and whoever is talking mutes their own speaker meanwhile.
    /// Gain control stays on, so quiet sounds can be heard.
    static let microphoneConstraints = RTCMediaConstraints(
        mandatoryConstraints: [
            "googNoiseSuppression": "false",
            "googEchoCancellation": "false",
            "googHighpassFilter": "false",
        ],
        optionalConstraints: nil
    )
}

/// A WebRTC connection with the other end of a control channel.
/// It sends its candidates over the channel and only accepts the other side's if they're on the local
/// network. Everything is used from the main thread; WebRTC callbacks are hopped onto it.
final class PeerLink: NSObject, RTCPeerConnectionDelegate {
    private static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "webrtc")
    let connection: RTCPeerConnection
    private let channel: ControlChannel
    private var pendingCandidates: [RTCIceCandidate] = []
    private var hasRemoteDescription = false
    private var closed = false

    var onIceState: ((RTCIceConnectionState) -> Void)?
    /// Negotiation failed: the owner closes the channel and starts over.
    var onFailure: (() -> Void)?
    var onRemoteVideo: ((RTCVideoTrack) -> Void)?
    /// Candidates dropped for not being on the local network (for diagnostics).
    private(set) var rejectedCandidates = 0

    init?(channel: ControlChannel, factory: RTCPeerConnectionFactory) {
        self.channel = channel
        let placeholder = factory.peerConnection(with: RTC.configuration(), constraints: RTC.constraints, delegate: nil)
        guard let placeholder else { return nil }
        connection = placeholder
        super.init()
        connection.delegate = self
    }

    // MARK: Camera

    /// Video one way only; sound both ways, so a viewer can talk.
    func addTracks(video: RTCVideoTrack, audio: RTCAudioTrack) {
        connection.add(video, streamIds: ["camera"])
        connection.add(audio, streamIds: ["camera"])
        for transceiver in connection.transceivers {
            var error: NSError?
            transceiver.setDirection(transceiver.mediaType == .audio ? .sendRecv : .sendOnly, error: &error)
        }
    }

    /// Home Wi-Fi has bandwidth to spare: a much higher bitrate than WebRTC assumes, and if it still
    /// falls short, drop frames before resolution (a small, dark picture is pure noise).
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
        Self.log.error("Negotiation failed")
        DispatchQueue.main.async { [weak self] in
            guard let self, !closed else { return }
            onFailure?()
        }
    }

    // MARK: Viewer

    /// If the camera accepts voice (its sound goes both ways), this track is attached for talking.
    /// Reports, on the main thread, whether talking is possible.
    var onVoiceReady: ((Bool) -> Void)?

    func acceptOffer(_ sdp: String, voice: RTCAudioTrack) {
        let offer = RTCSessionDescription(type: .offer, sdp: Self.withoutRotationFlag(LocalNetwork.filterSDP(sdp)))
        connection.setRemoteDescription(offer) { [weak self] error in
            guard let self else { return }
            guard error == nil else { return fail() }
            DispatchQueue.main.async { self.remoteDescriptionSet() }
            let canTalk = attachVoice(voice, offer: sdp)
            connection.answer(for: RTC.constraints) { description, error in
                guard let description, error == nil else { return self.fail() }
                self.connection.setLocalDescription(description) { error in
                    guard error == nil else { return self.fail() }
                    DispatchQueue.main.async {
                        self.channel.send(.answer(sdp: description.sdp))
                        self.announceRemoteVideo()
                        self.onVoiceReady?(canTalk)
                    }
                }
            }
        }
    }

    /// Without the orientation extension (CVO) in the answer, the camera sends the picture already
    /// rotated: the iOS floating window can't rotate it.
    static func withoutRotationFlag(_ sdp: String) -> String {
        sdp.components(separatedBy: "\r\n")
            .filter { !($0.hasPrefix("a=extmap:") && $0.contains("urn:3gpp:video-orientation")) }
            .joined(separator: "\r\n")
    }

    /// A camera that doesn't accept voice offers its sound one way only (`sendonly`): then there's no talking.
    private func attachVoice(_ voice: RTCAudioTrack, offer: String) -> Bool {
        guard Self.audioIsTwoWay(offer),
              let transceiver = connection.transceivers.first(where: { $0.mediaType == .audio })
        else { return false }
        var error: NSError?
        transceiver.sender.track = voice
        transceiver.setDirection(.sendRecv, error: &error)
        return error == nil
    }

    static func audioIsTwoWay(_ sdp: String) -> Bool {
        let sections = sdp.components(separatedBy: "\r\nm=")
        guard let audio = sections.first(where: { $0.hasPrefix("audio ") || $0.hasPrefix("m=audio ") }) else { return false }
        return audio.contains("a=sendrecv")
    }

    private func announceRemoteVideo() {
        for transceiver in connection.transceivers where transceiver.mediaType == .video {
            if let track = transceiver.receiver.track as? RTCVideoTrack { onRemoteVideo?(track) }
        }
    }

    // MARK: Both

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
        onVoiceReady = nil
        connection.delegate = nil
        connection.close()
    }

    // MARK: RTCPeerConnectionDelegate (called on WebRTC's signaling thread)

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
        Self.log.info("Started receiving \(transceiver.mediaType == .video ? "video" : "audio", privacy: .public)")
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
