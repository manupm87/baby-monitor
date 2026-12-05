import CryptoKit
import Foundation

/// Cifrado del canal de control: AES-256-GCM, una clave por sentido.
///
/// Las claves salen de `HKDF-SHA256(clave de casa, sal = aleatorio del espectador ‖ aleatorio de la cámara)`,
/// con `info` distinto para cada sentido. El nonce de 12 bytes es un contador (4 bytes a cero y 8 en
/// big-endian) que empieza en 0 en cada sentido: con claves nuevas en cada conexión no se repite nunca.
/// Un mensaje de otra conexión, de otro sentido, repetido o fuera de orden no descifra.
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
        let cameraToViewer = derive("bm1 camara-espectador")
        let viewerToCamera = derive("bm1 espectador-camara")
        sendKey = role == .camera ? cameraToViewer : viewerToCamera
        receiveKey = role == .camera ? viewerToCamera : cameraToViewer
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

/// Mensajes en el cable: 4 bytes de longitud en big-endian y después el mensaje cifrado.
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

    /// Añade bytes recibidos y devuelve los mensajes completos.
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
