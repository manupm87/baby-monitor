import CryptoKit
import Foundation

/// Control channel encryption: AES-256-GCM, one key per direction.
///
/// The keys come from `HKDF-SHA256(house key, salt = viewer nonce ‖ camera nonce)`, with a different
/// `info` for each direction. The 12-byte nonce is a counter (4 zero bytes and 8 big-endian bytes)
/// that starts at 0 in each direction: with fresh keys on every connection it never repeats.
/// A message from another connection, from the other direction, replayed or out of order won't decrypt.
struct SessionCrypto {
    static let tagSize = 16

    private let sendKey: SymmetricKey
    private let receiveKey: SymmetricKey
    private var sendCounter: UInt64 = 0
    private var receiveCounter: UInt64 = 0

    init(house: HouseKey, role: Role, mine: Data, theirs: Data) {
        let (cameraNonce, viewerNonce) = role == .camera ? (mine, theirs) : (theirs, mine)
        let salt = viewerNonce + cameraNonce
        func derive(_ info: String) -> SymmetricKey {
            HKDF<SHA256>.deriveKey(
                inputKeyMaterial: house.symmetricKey, salt: salt, info: Data(info.utf8), outputByteCount: 32
            )
        }
        let cameraToViewer = derive("bm1 camera-to-viewer")
        let viewerToCamera = derive("bm1 viewer-to-camera")
        sendKey = role == .camera ? cameraToViewer : viewerToCamera
        receiveKey = role == .camera ? viewerToCamera : cameraToViewer
    }

    /// One key both ways, starting at `counter`: for checking the test vectors.
    init(key: Data, counter: UInt64) {
        sendKey = SymmetricKey(data: key)
        receiveKey = sendKey
        sendCounter = counter
        receiveCounter = counter
    }

    mutating func seal(_ plaintext: Data) throws -> Data {
        let nonce = try Self.nonce(sendCounter)
        sendCounter += 1
        let box = try AES.GCM.seal(plaintext, using: sendKey, nonce: nonce)
        return box.ciphertext + box.tag
    }

    mutating func open(_ sealed: Data) throws -> Data {
        guard sealed.count >= Self.tagSize else { throw CryptoKitError.authenticationFailure }
        let box = try AES.GCM.SealedBox(
            nonce: try Self.nonce(receiveCounter),
            ciphertext: sealed.prefix(sealed.count - Self.tagSize),
            tag: sealed.suffix(Self.tagSize)
        )
        let plaintext = try AES.GCM.open(box, using: receiveKey)
        receiveCounter += 1
        return plaintext
    }

    private static func nonce(_ counter: UInt64) throws -> AES.GCM.Nonce {
        var bytes = Data(count: 4)
        withUnsafeBytes(of: counter.bigEndian) { bytes.append(contentsOf: $0) }
        return try AES.GCM.Nonce(data: bytes)
    }
}

/// Messages on the wire: a 4-byte big-endian length, then the encrypted message.
enum FrameCodec {
    static let maxFrameSize = 1 << 20

    static func encode(_ payload: Data) -> Data {
        var frame = Data()
        withUnsafeBytes(of: UInt32(payload.count).bigEndian) { frame.append(contentsOf: $0) }
        return frame + payload
    }
}

struct FrameDecoder {
    enum DecodeError: Error { case frameTooLarge }

    private var buffer = Data()

    /// Appends received bytes and returns the complete messages.
    mutating func push(_ data: Data) throws -> [Data] {
        buffer.append(data)
        var frames: [Data] = []
        while buffer.count >= 4 {
            let start = buffer.startIndex
            let length = buffer[start..<start + 4].reduce(0) { $0 << 8 | Int($1) }
            guard length <= FrameCodec.maxFrameSize else { throw DecodeError.frameTooLarge }
            guard buffer.count >= 4 + length else { break }
            frames.append(Data(buffer[start + 4..<start + 4 + length]))
            buffer = Data(buffer[(start + 4 + length)...])
        }
        return frames
    }
}
