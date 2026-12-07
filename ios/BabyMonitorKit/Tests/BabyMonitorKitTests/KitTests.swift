import Foundation
import Testing
@testable import BabyMonitorKit

@Suite struct HouseKeyTests {
    @Test func linkRoundTrip() throws {
        let key = HouseKey.random()
        let url = PairingLink.url(for: key)
        #expect(url.absoluteString.hasPrefix("babymonitor://home#"))
        #expect(PairingLink.key(from: url) == key)
        #expect(PairingLink.key(from: "  \(url.absoluteString)\n") == key)
        // A whole shared message, with text before and punctuation after the link.
        #expect(PairingLink.key(from: "To watch the baby: open Monitor.\n\(url.absoluteString).") == key)
        #expect(PairingLink.key(from: "Para ver al bebé (\(url.absoluteString)) en casa") == key)
        #expect(PairingLink.key(from: "no link here") == nil)
    }

    @Test func rejectsBadLinks() {
        let good = HouseKey.random().base64URL
        #expect(PairingLink.key(from: "https://home#\(good)") == nil)
        #expect(PairingLink.key(from: "babymonitor://other#\(good)") == nil)
        #expect(PairingLink.key(from: "babymonitor://home#") == nil)
        #expect(PairingLink.key(from: "babymonitor://home#abc") == nil)  // too short
        #expect(PairingLink.key(from: "babymonitor://home#\(good)+") == nil)  // not base64url
    }

    @Test func serviceNameIsStableAndPerHouse() throws {
        let key = try #require(HouseKey(data: Data(repeating: 7, count: 32)))
        #expect(key.serviceName == key.serviceName)
        #expect(key.serviceName.hasPrefix("bm-"))
        #expect(key.serviceName.count == 19)
        #expect(HouseKey.random().serviceName != key.serviceName)
    }
}

@Suite struct MessageTests {
    static let all: [Message] = [
        .hello(Hello(role: .viewer, id: "abc")),
        .offer(sdp: "v=0\r\n"),
        .answer(sdp: "v=0\r\n"),
        .candidate(Candidate(sdp: "candidate:1 1 udp 1 192.168.1.2 5000 typ host", sdpMid: "0", sdpMLineIndex: 0)),
        .candidate(Candidate(sdp: "candidate:x", sdpMid: nil, sdpMLineIndex: 1)),
        .beat(Beat(streaming: true, viewers: 2, night: false)),
        .beat(Beat(streaming: false, viewers: 0, night: true, reason: "Camera interrupted")),
        .beat(Beat(streaming: true, video: false, viewers: 1, night: false, reason: "In the background", cause: "background")),
        .beat(Beat(streaming: true, video: false, viewers: 1, night: false)),
        .beat(Beat(streaming: true, viewers: 1, night: false, battery: 45, charging: true, thermal: "nominal")),
        .beat(Beat(streaming: true, viewers: 1, night: false, battery: 0, charging: false, thermal: "thermal-from-the-future")),
        .night(on: true),
        .beat(Beat(streaming: true, viewers: 1, night: false, lullaby: "brahms")),
        .lullaby("noise"),
        .lullaby(nil),
        .snapshot(nil),
        .snapshot(Data([0xFF, 0xD8, 0xFF, 0x00])),
        .bye,
    ]

    @Test(arguments: all) func roundTrip(_ message: Message) throws {
        #expect(try Message.decode(message.encoded()) == message)
    }

    @Test func wireNames() throws {
        let json = try #require(String(data: Message.hello(Hello(role: .camera, id: "x")).encoded(), encoding: .utf8))
        #expect(json == #"{"id":"x","role":"camera","t":"hello","v":1}"#)
    }

    @Test func beatWithoutImageFieldMeansVideo() throws {
        let beat = try Message.decode(Data(#"{"t":"heartbeat","streaming":true,"viewers":1,"night":false}"#.utf8))
        #expect(beat == .beat(Beat(streaming: true, video: true, viewers: 1, night: false)))
    }

    @Test func unknownTypeAndMalformed() throws {
        #expect(try Message.decode(Data(#"{"t":"future","x":1}"#.utf8)) == .unknown("future"))
        #expect(throws: MessageError.self) { try Message.decode(Data(#"{"t":"night","on":1}"#.utf8)) }
        #expect(try Message.decode(Data(#"{"t":"lullaby"}"#.utf8)) == .lullaby(nil))
        #expect(throws: MessageError.self) { try Message.decode(Data(#"{"t":"lullaby","id":3}"#.utf8)) }
        #expect(throws: MessageError.self) { try Message.decode(Data(#"{"t":"hello","role":"other","id":"x","v":1}"#.utf8)) }
        #expect(throws: (any Error).self) { try Message.decode(Data("no json".utf8)) }
    }
}

@Suite struct CryptoTests {
    let house = HouseKey.random()
    let cameraNonce = Data(repeating: 1, count: 16)
    let viewerNonce = Data(repeating: 2, count: 16)

    @Test func bothDirections() throws {
        var camera = SessionCrypto(house: house, role: .camera, mine: cameraNonce, theirs: viewerNonce)
        var viewer = SessionCrypto(house: house, role: .viewer, mine: viewerNonce, theirs: cameraNonce)
        for i in 0..<3 {
            #expect(try viewer.open(camera.seal(Data("c\(i)".utf8))) == Data("c\(i)".utf8))
            #expect(try camera.open(viewer.seal(Data("v\(i)".utf8))) == Data("v\(i)".utf8))
        }
    }

    @Test func wrongKeyReplayAndReflectionFail() throws {
        var camera = SessionCrypto(house: house, role: .camera, mine: cameraNonce, theirs: viewerNonce)
        var stranger = SessionCrypto(house: .random(), role: .viewer, mine: viewerNonce, theirs: cameraNonce)
        var viewer = SessionCrypto(house: house, role: .viewer, mine: viewerNonce, theirs: cameraNonce)

        let first = try camera.seal(Data("hello".utf8))
        #expect(throws: (any Error).self) { try stranger.open(first) }

        _ = try viewer.open(first)
        #expect(throws: (any Error).self) { try viewer.open(first) }  // replayed

        var cameraCopy = SessionCrypto(house: house, role: .camera, mine: cameraNonce, theirs: viewerNonce)
        #expect(throws: (any Error).self) { try cameraCopy.open(first) }  // reflected back to the sender
    }

    @Test func framing() throws {
        let a = FrameCodec.encode(Data("one".utf8))
        let b = FrameCodec.encode(Data())
        let c = FrameCodec.encode(Data(repeating: 9, count: 300))
        var decoder = FrameDecoder()
        let stream = a + b + c
        var frames: [Data] = []
        for byte in stream { frames += try decoder.push(Data([byte])) }
        #expect(frames == [Data("one".utf8), Data(), Data(repeating: 9, count: 300)])

        var big = FrameDecoder()
        #expect(throws: (any Error).self) { try big.push(Data([0x7f, 0, 0, 0])) }
    }
}

@Suite struct LocalNetworkTests {
    @Test(arguments: [
        "10.0.0.1", "172.16.0.1", "172.31.255.255", "192.168.1.20", "169.254.3.4",
        "fe80::1", "fe80::1%en0", "fd12:3456::1", "fc00::1", "iphone.local",
    ])
    func local(_ host: String) { #expect(LocalNetwork.isLocal(host)) }

    @Test(arguments: [
        "8.8.8.8", "172.32.0.1", "172.15.0.1", "192.169.0.1", "127.0.0.1",
        "2a01:4f8::1", "::1", "example.com", "",
    ])
    func notLocal(_ host: String) { #expect(!LocalNetwork.isLocal(host)) }

    @Test func candidates() {
        #expect(LocalNetwork.isAllowedCandidate("candidate:1 1 udp 2122260223 192.168.1.5 54321 typ host generation 0"))
        #expect(LocalNetwork.isAllowedCandidate("a=candidate:1 1 udp 2122260223 fe80::1 54321 typ host"))
        #expect(!LocalNetwork.isAllowedCandidate("candidate:1 1 udp 2122260223 2a01:4f8::1 54321 typ host"))
        #expect(!LocalNetwork.isAllowedCandidate("candidate:1 1 udp 1686052607 192.168.1.5 54321 typ srflx raddr 0.0.0.0"))
        #expect(!LocalNetwork.isAllowedCandidate("garbage"))
    }

    @Test func sdpBodies() {
        let sdp = [
            "v=0", "m=video 9 UDP/TLS/RTP/SAVPF 96",
            "a=candidate:1 1 udp 2122260223 192.168.1.5 54321 typ host",
            "a=candidate:2 1 udp 1686052607 8.8.8.8 54321 typ srflx raddr 192.168.1.5 rport 1",
            "a=candidate:3 1 udp 2122260223 2a01:4f8::1 54321 typ host",
            "a=mid:0", "",
        ].joined(separator: "\r\n")
        let filtered = LocalNetwork.filterSDP(sdp)
        #expect(filtered.contains("192.168.1.5 54321 typ host"))
        #expect(!filtered.contains("8.8.8.8"))
        #expect(!filtered.contains("2a01:4f8::1"))
        #expect(filtered.contains("a=mid:0\r\n"))
    }
}

@Suite struct SignalWatchTests {
    let t0 = Date(timeIntervalSince1970: 1000)

    @Test func lifecycle() {
        var watch = SignalWatch()
        #expect(watch.status(at: t0) == .searching)
        let beat = Beat(streaming: true, viewers: 1, night: false)
        watch.beat(beat, at: t0)
        #expect(watch.status(at: t0.addingTimeInterval(8)) == .live(beat))
        #expect(watch.status(at: t0.addingTimeInterval(8.5)) == .lost(.noBeat))
        watch.beat(Beat(streaming: false, viewers: 1, night: false, reason: "x"), at: t0)
        #expect(watch.status(at: t0) == .lost(.cameraStopped(cause: nil, reason: "x")))
        watch.beat(Beat(streaming: false, viewers: 1, night: false, reason: "y", cause: "microphone-interrupted"), at: t0)
        #expect(watch.status(at: t0) == .lost(.cameraStopped(cause: "microphone-interrupted", reason: "y")))
        watch.disconnected()
        #expect(watch.status(at: t0) == .lost(.disconnected))
    }
}

@Suite struct AlarmTests {
    let t0 = Date(timeIntervalSince1970: 1000)
    let beat = Beat(streaming: true, viewers: 1, night: false)

    @Test func localAudioCutIsALossAfterFiveSeconds() {
        var watch = SignalWatch()
        watch.beat(beat, at: t0)
        #expect(watch.status(at: t0.addingTimeInterval(4), audioStoppedSince: t0) == .live(beat))
        #expect(watch.status(at: t0.addingTimeInterval(5), audioStoppedSince: t0) == .lost(.audioStopped))
        // Without heartbeats, the camera's reason takes precedence.
        #expect(watch.status(at: t0.addingTimeInterval(9), audioStoppedSince: t0) == .lost(.noBeat))
        // Before seeing the camera there's nothing to lose.
        #expect(SignalWatch().status(at: t0, audioStoppedSince: t0.addingTimeInterval(-60)) == .searching)
    }

    @Test func latchSilencesOnlyTheCurrentReason() {
        var latch = AlarmLatch()
        let s1 = latch.update(nil); #expect(!s1)
        let s2 = latch.update(.noBeat); #expect(s2)
        latch.silence()
        let s3 = latch.update(.noBeat); #expect(!s3)
        let s4 = latch.update(.disconnected); #expect(s4)  // another reason: sounds again
        latch.silence()
        let s5 = latch.update(nil); #expect(!s5)
        let s6 = latch.update(.disconnected); #expect(s6)  // another episode
    }

    @Test func aCameraStopIsTheSameLossWhileItsCauseIs() {
        let mic = SignalWatch.Loss.cameraStopped(cause: "microphone-interrupted", reason: "A call has the microphone")
        // Same cause, other text: the same loss, so a silenced alarm stays silenced.
        #expect(mic == .cameraStopped(cause: "microphone-interrupted", reason: "Una llamada tiene el micrófono"))
        #expect(mic != .cameraStopped(cause: "camera-failed", reason: "A call has the microphone"))
        // A cause against none: different. Without causes (older cameras), the text decides.
        #expect(mic != .cameraStopped(cause: nil, reason: "A call has the microphone"))
        #expect(SignalWatch.Loss.cameraStopped(cause: nil, reason: "x") == .cameraStopped(cause: nil, reason: "x"))
        #expect(SignalWatch.Loss.cameraStopped(cause: nil, reason: "x") != .cameraStopped(cause: nil, reason: "y"))
        #expect(mic != .noBeat)

        var latch = AlarmLatch()
        let s1 = latch.update(mic); #expect(s1)
        latch.silence()
        let s2 = latch.update(.cameraStopped(cause: "microphone-interrupted", reason: "other text")); #expect(!s2)
        let s3 = latch.update(.cameraStopped(cause: "camera-failed", reason: nil)); #expect(s3)
    }

    @Test func causeReadsAsAnIssueWhenKnown() {
        #expect(Beat(streaming: true, viewers: 1, night: false, cause: "split-view").issue == .splitView)
        #expect(Beat(streaming: true, viewers: 1, night: false, cause: "from-the-future").issue == nil)
        #expect(Beat(streaming: true, viewers: 1, night: false).issue == nil)
        #expect(CameraIssue.allCases.map(\.rawValue) == [
            "background", "camera-in-use", "split-view", "overheated", "camera-interrupted",
            "camera-denied", "no-camera", "camera-unavailable", "camera-failed", "microphone-interrupted",
        ])
    }

    @Test func thermalReadsAsAStateWhenKnown() {
        #expect(Beat(streaming: true, viewers: 1, night: false, thermal: "serious").thermalState == .serious)
        #expect(Beat(streaming: true, viewers: 1, night: false, thermal: "thermal-from-the-future").thermalState == nil)
        #expect(Beat(streaming: true, viewers: 1, night: false).thermalState == nil)
        #expect(ThermalState.allCases.map(\.rawValue) == ["nominal", "fair", "serious", "critical"])
        #expect(ThermalState.allCases.filter(\.isHot) == [.serious, .critical])
    }

    @Test func theCameraNeedsAttentionWhenDrainingOrHot() {
        func beat(_ battery: Int?, _ charging: Bool?, _ thermal: String? = nil) -> Beat {
            Beat(streaming: true, viewers: 1, night: false, battery: battery, charging: charging, thermal: thermal)
        }
        // Unknown is never a warning.
        #expect(!beat(nil, nil).needsAttention)
        #expect(!beat(nil, false, "thermal-from-the-future").needsAttention)
        // Low battery: 20 % or less, not plugged in (unknown charging counts as not plugged in).
        #expect(beat(20, false).batteryLow && !beat(20, false).batteryCritical)
        #expect(!beat(21, false).batteryLow)
        #expect(beat(15, nil).batteryLow)
        #expect(!beat(5, true).batteryLow && !beat(5, true).needsAttention)
        #expect(beat(10, false).batteryCritical && beat(10, false).needsAttention)
        #expect(!beat(11, false).batteryCritical)
        // Too hot: serious or critical, plugged in or not.
        #expect(!beat(80, true, "fair").needsAttention)
        #expect(beat(80, true, "serious").overheating && beat(80, true, "serious").needsAttention)
        #expect(beat(nil, nil, "critical").needsAttention)
    }

    @Test func batteryOutOfRangeIsMalformed() throws {
        func read(_ json: String) throws -> Message { try Message.decode(Data(json.utf8)) }
        let base = #"{"t":"heartbeat","streaming":true,"viewers":1,"night":false"#
        #expect(try read(base + #","battery":0}"#) == .beat(Beat(streaming: true, viewers: 1, night: false, battery: 0)))
        #expect(try read(base + #","battery":100.0}"#) == .beat(Beat(streaming: true, viewers: 1, night: false, battery: 100)))
        for bad in [#""battery":101"#, #""battery":-1"#, #""battery":true"#, #""charging":0"#, #""thermal":1"#] {
            #expect(throws: MessageError.self) { try read(base + "," + bad + "}") }
        }
    }
}
