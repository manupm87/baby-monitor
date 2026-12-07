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

    /// Video cap. A baby monitor is about now, not about a pretty picture: a lower cap keeps the
    /// encoder and the Wi-Fi far from their limits, so nothing queues up and nothing arrives late.
    static let maxVideoBitrate = 2_500_000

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
    private let factory: RTCPeerConnectionFactory
    private var pendingCandidates: [RTCIceCandidate] = []
    private var hasRemoteDescription = false
    private var closed = false
    private var statsTimer: Timer?

    var onIceState: ((RTCIceConnectionState) -> Void)?
    /// Negotiation failed: the owner closes the channel and starts over.
    var onFailure: (() -> Void)?
    var onRemoteVideo: ((RTCVideoTrack) -> Void)?
    /// Candidates dropped for not being on the local network (for diagnostics).
    private(set) var rejectedCandidates = 0

    init?(channel: ControlChannel, factory: RTCPeerConnectionFactory) {
        self.channel = channel
        self.factory = factory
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
            if transceiver.mediaType == .video { preferHardwareCodec(transceiver) }
        }
    }

    /// H.264 first: iPhones encode and decode it in hardware (less delay, heat and battery than VP8
    /// in software at 1080p). VP8 stays as a fallback for a viewer that can't decode H.264.
    private func preferHardwareCodec(_ transceiver: RTCRtpTransceiver) {
        let codecs = factory.rtpSenderCapabilities(forKind: kRTCMediaStreamTrackKindVideo).codecs
        let h264 = codecs.filter { $0.name.caseInsensitiveCompare("H264") == .orderedSame }
        guard !h264.isEmpty else { return }
        let ordered = h264 + codecs.filter { $0.name.caseInsensitiveCompare("H264") != .orderedSame }
        // Swift resolves this name to the old non-throwing variant (the throwing one has the same
        // Swift name). It's equivalent: an invalid list is ignored and WebRTC keeps its default order.
        transceiver.setCodecPreferences(ordered)
    }

    /// Real time over quality: if the Wi-Fi or the encoder fall short, WebRTC lowers resolution and
    /// frame rate together ("balanced") instead of holding 1080p and letting frames back up.
    private func tuneVideoSender() {
        for sender in connection.senders where sender.track?.kind == kRTCMediaStreamTrackKindVideo {
            let parameters = sender.parameters
            for encoding in parameters.encodings {
                encoding.maxBitrateBps = NSNumber(value: RTC.maxVideoBitrate)
                encoding.maxFramerate = 30
                encoding.networkPriority = .high
            }
            parameters.degradationPreference = NSNumber(value: RTCDegradationPreference.balanced.rawValue)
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

    /// Every few seconds, one log line with what matters for latency: how long media waits in the
    /// receive buffers, decode and encode times, frame rates and drops, why the encoder is holding
    /// back, and the round trip. `log stream --predicate 'category == "stats"'` shows it live.
    private func startStats() {
        guard statsTimer == nil, !closed else { return }
        statsTimer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in
            self?.connection.statistics { report in Self.statsLog.info("\(Self.summary(report), privacy: .public)") }
        }
    }

    private static let statsLog = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "stats")

    static func summary(_ report: RTCStatisticsReport) -> String {
        func num(_ v: NSObject?) -> Double { (v as? NSNumber)?.doubleValue ?? 0 }
        func ms(_ v: Double) -> String { String(format: "%.0fms", v * 1000) }
        var parts: [String] = []
        for stat in report.statistics.values {
            let v = stat.values
            switch stat.type {
            case "inbound-rtp":
                let kind = (v["kind"] as? String) ?? "?"
                let emitted = num(v["jitterBufferEmittedCount"])
                let buffer = emitted > 0 ? num(v["jitterBufferDelay"]) / emitted : 0
                var line = "in \(kind): buffer \(ms(buffer)) target \(ms(emitted > 0 ? num(v["jitterBufferTargetDelay"]) / emitted : 0))"
                line += " lost \(Int(num(v["packetsLost"])))"
                if kind == "video" {
                    let decoded = num(v["framesDecoded"])
                    line += " \(Int(num(v["frameWidth"])))x\(Int(num(v["frameHeight"])))@\(Int(num(v["framesPerSecond"])))"
                    line += " decode \(ms(decoded > 0 ? num(v["totalDecodeTime"]) / decoded : 0))"
                    line += " dropped \(Int(num(v["framesDropped"])))/\(Int(decoded))"
                    line += " decoder \((v["decoderImplementation"] as? String) ?? "?")"
                }
                parts.append(line)
            case "outbound-rtp":
                let kind = (v["kind"] as? String) ?? "?"
                var line = "out \(kind)"
                if kind == "video" {
                    let encoded = num(v["framesEncoded"])
                    line += " \(Int(num(v["frameWidth"])))x\(Int(num(v["frameHeight"])))@\(Int(num(v["framesPerSecond"])))"
                    line += " encode \(ms(encoded > 0 ? num(v["totalEncodeTime"]) / encoded : 0))"
                    line += " limited \((v["qualityLimitationReason"] as? String) ?? "?")"
                    line += " \(Int(num(v["targetBitrate"]) / 1000))kbps"
                    line += " encoder \((v["encoderImplementation"] as? String) ?? "?")"
                }
                parts.append(line)
            case "candidate-pair" where (v["nominated"] as? NSNumber)?.boolValue == true:
                parts.append("rtt \(ms(num(v["currentRoundTripTime"]))) out \(Int(num(v["availableOutgoingBitrate"]) / 1000))kbps")
            default:
                break
            }
        }
        return parts.sorted().joined(separator: " | ")
    }

    func close() {
        statsTimer?.invalidate()
        statsTimer = nil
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
        if newState == .connected || newState == .completed {
            DispatchQueue.main.async { self.startStats() }
        }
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
