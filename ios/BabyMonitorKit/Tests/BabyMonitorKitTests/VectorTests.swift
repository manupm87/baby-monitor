import Foundation
import Testing
@testable import BabyMonitorKit

/// The shared protocol vectors (`docs/protocol-vectors.json`), written by the reference implementation in
/// `scripts/protocol` and checked by the Android core too: what passes here talks to Android.
private struct Vectors: Decodable {
    struct Constants: Decodable {
        let serviceType: String
        let magic: String
        let nonceSize: Int
        let maxFrame: Int
        let linkPrefix: String
        let lullabies: [String]
    }

    struct HouseKeyVector: Decodable {
        let key: String
        let base64url: String
        let link: String
        let serviceName: String
    }

    struct Links: Decodable {
        struct Valid: Decodable {
            let text: String
            let key: String
        }

        let valid: [Valid]
        let invalid: [String]
    }

    struct SessionKeys: Decodable {
        let houseKey: String
        let viewerNonce: String
        let cameraNonce: String
        let cameraToViewer: String
        let viewerToCamera: String
    }

    struct Sealed: Decodable {
        let key: String
        let counter: String
        let plaintext: String
        let sealed: String
        let frame: String
    }

    struct Handshake: Decodable {
        let houseKey: String
        let viewerNonce: String
        let cameraNonce: String
        let viewerSends: [String]
        let cameraSends: [String]
        let viewerToCamera: String
        let cameraToViewer: String
    }

    struct Reading: Decodable {
        let text: String
        let reads: String
    }

    struct Addresses: Decodable {
        let local: [String]
        let notLocal: [String]
    }

    struct CandidateVector: Decodable {
        let sdp: String
        let allowed: Bool
    }

    let version: Int
    let constants: Constants
    let houseKeys: [HouseKeyVector]
    let links: Links
    let sessionKeys: [SessionKeys]
    let sealed: [Sealed]
    let handshake: Handshake
    let messages: [String]
    let readings: [Reading]
    let localAddresses: Addresses
    let candidates: [CandidateVector]

    static let shared: Vectors = {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("docs/protocol-vectors.json")
        do {
            return try JSONDecoder().decode(Vectors.self, from: Data(contentsOf: url))
        } catch {
            fatalError("Can't read \(url.path): \(error)")
        }
    }()
}

private extension Data {
    init(hex: String) {
        var bytes = [UInt8]()
        var index = hex.startIndex
        while index < hex.endIndex {
            let next = hex.index(index, offsetBy: 2)
            bytes.append(UInt8(hex[index..<next], radix: 16)!)
            index = next
        }
        self.init(bytes)
    }

    var hex: String { map { String(format: "%02x", $0) }.joined() }
}

extension SessionCrypto {
    static func single(key: String, counter: UInt64 = 0) -> SessionCrypto? {
        SessionCrypto(key: Data(hex: key), counter: counter)
    }
}

private func house(_ hex: String) throws -> HouseKey {
    try #require(HouseKey(data: Data(hex: hex)))
}

/// The two directions of a session, as each side sees them.
private func crypto(_ s: Vectors.SessionKeys) throws -> (camera: SessionCrypto, viewer: SessionCrypto) {
    let key = try house(s.houseKey)
    let viewerNonce = Data(hex: s.viewerNonce)
    let cameraNonce = Data(hex: s.cameraNonce)
    return (
        SessionCrypto(house: key, role: .camera, mine: cameraNonce, theirs: viewerNonce),
        SessionCrypto(house: key, role: .viewer, mine: viewerNonce, theirs: cameraNonce)
    )
}

@Suite struct ProtocolVectorTests {
    private let v = Vectors.shared

    @Test func constants() {
        #expect(v.version == protocolVersion)
        #expect(v.constants.serviceType == bonjourServiceType)
        #expect(Data(hex: v.constants.magic) == ControlChannel.magic)
        #expect(v.constants.nonceSize == ControlChannel.nonceSize)
        #expect(v.constants.maxFrame == FrameCodec.maxFrameSize)
        #expect(v.constants.linkPrefix == "\(PairingLink.scheme)://\(PairingLink.host)#")
        #expect(v.constants.lullabies == Lullaby.allCases.map(\.rawValue))
    }

    @Test func houseKeys() throws {
        for vector in v.houseKeys {
            let key = try house(vector.key)
            #expect(key.base64URL == vector.base64url)
            #expect(PairingLink.url(for: key).absoluteString == vector.link)
            #expect(key.serviceName == vector.serviceName)
        }
    }

    @Test func links() {
        for link in v.links.valid {
            #expect(PairingLink.key(from: link.text)?.data == Data(hex: link.key), "\(link.text)")
        }
        for text in v.links.invalid {
            #expect(PairingLink.key(from: text) == nil, "\(text)")
        }
    }

    /// The keys are checked through what they do: each side seals with its own and opens with the other's.
    @Test func sessionKeys() throws {
        for s in v.sessionKeys {
            var (camera, viewer) = try crypto(s)
            let probe = Data("probe".utf8)
            var cameraToViewer = try #require(SessionCrypto.single(key: s.cameraToViewer))
            var viewerToCamera = try #require(SessionCrypto.single(key: s.viewerToCamera))
            #expect(try camera.seal(probe) == cameraToViewer.seal(probe))
            #expect(try viewer.seal(probe) == viewerToCamera.seal(probe))
        }
    }

    @Test func sealedFrames() throws {
        for s in v.sealed {
            let counter = try #require(UInt64(s.counter))
            var crypto = try #require(SessionCrypto.single(key: s.key, counter: counter))
            let sealed = try crypto.seal(Data(s.plaintext.utf8))
            #expect(sealed.hex == s.sealed)
            #expect(FrameCodec.encode(sealed).hex == s.frame)
            var opener = try #require(SessionCrypto.single(key: s.key, counter: counter))
            #expect(try opener.open(Data(hex: s.sealed)) == Data(s.plaintext.utf8))
        }
    }

    /// Both sides of a whole connection, byte for byte, and the receiving side reads it back even when the
    /// bytes arrive one at a time.
    @Test func handshake() throws {
        let h = v.handshake
        let s = Vectors.SessionKeys(houseKey: h.houseKey, viewerNonce: h.viewerNonce, cameraNonce: h.cameraNonce,
                                    cameraToViewer: "", viewerToCamera: "")
        var (camera, viewer) = try crypto(s)

        var fromViewer = ControlChannel.magic + Data(hex: h.viewerNonce)
        for text in h.viewerSends { fromViewer += FrameCodec.encode(try viewer.seal(Data(text.utf8))) }
        #expect(fromViewer.hex == h.viewerToCamera)
        var fromCamera = ControlChannel.magic + Data(hex: h.cameraNonce)
        for text in h.cameraSends { fromCamera += FrameCodec.encode(try camera.seal(Data(text.utf8))) }
        #expect(fromCamera.hex == h.cameraToViewer)

        var (cameraReader, viewerReader) = try crypto(s)
        #expect(try read(Data(hex: h.viewerToCamera), with: &cameraReader) == h.viewerSends)
        #expect(try read(Data(hex: h.cameraToViewer), with: &viewerReader) == h.cameraSends)
    }

    private func read(_ bytes: Data, with crypto: inout SessionCrypto) throws -> [String] {
        let preambleSize = ControlChannel.magic.count + ControlChannel.nonceSize
        var decoder = FrameDecoder()
        var texts: [String] = []
        for byte in bytes.dropFirst(preambleSize) {
            for frame in try decoder.push(Data([byte])) {
                texts.append(String(decoding: try crypto.open(frame), as: UTF8.self))
            }
        }
        return texts
    }

    @Test func canonicalMessages() throws {
        for text in v.messages {
            let message = try Message.decode(Data(text.utf8))
            #expect(String(decoding: try message.encoded(), as: UTF8.self) == text)
        }
    }

    @Test func readings() {
        for reading in v.readings {
            let result: String
            do {
                let message = try Message.decode(Data(reading.text.utf8))
                if case .unknown = message {
                    result = "ignored"
                } else {
                    result = String(decoding: try message.encoded(), as: UTF8.self)
                }
            } catch {
                result = "malformed"
            }
            #expect(result == reading.reads, "\(reading.text)")
        }
    }

    @Test func localAddresses() {
        for address in v.localAddresses.local { #expect(LocalNetwork.isLocal(address), "\(address)") }
        for address in v.localAddresses.notLocal { #expect(!LocalNetwork.isLocal(address), "\(address)") }
        for candidate in v.candidates {
            #expect(LocalNetwork.isAllowedCandidate(candidate.sdp) == candidate.allowed, "\(candidate.sdp)")
        }
    }
}
