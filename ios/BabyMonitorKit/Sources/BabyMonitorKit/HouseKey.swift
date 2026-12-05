import CryptoKit
import Foundation

/// La clave de casa: 32 bytes aleatorios que crea la cámara y viajan en el QR.
/// Con ella se reconoce el servicio Bonjour de la cámara y se cifra el canal de control.
public struct HouseKey: Equatable, Sendable {
    public static let byteCount = 32

    public let data: Data

    public init?(data: Data) {
        guard data.count == Self.byteCount else { return nil }
        self.data = data
    }

    public static func random() -> HouseKey {
        let bytes = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0) }
        return HouseKey(data: bytes)!
    }

    var symmetricKey: SymmetricKey { SymmetricKey(data: data) }

    /// Nombre del servicio Bonjour: `bm-` y los 8 primeros bytes de `HMAC(clave, "servicio")`.
    /// La red ve el nombre, no la clave, y dos casas en la misma wifi no se mezclan.
    public var serviceName: String {
        let mac = HMAC<SHA256>.authenticationCode(for: Data("servicio".utf8), using: symmetricKey)
        return "bm-" + Data(mac).prefix(8).map { String(format: "%02x", $0) }.joined()
    }

    public var base64URL: String { Base64URL.encode(data) }

    public init?(base64URL text: String) {
        guard let bytes = Base64URL.decode(text) else { return nil }
        self.init(data: bytes)
    }
}

/// El enlace del QR: `babymonitor://casa#<clave en base64url>`.
/// La clave va en el fragmento, como en la web.
public enum PairingLink {
    public static let scheme = "babymonitor"
    public static let host = "casa"

    public static func url(for key: HouseKey) -> URL {
        URL(string: "\(scheme)://\(host)#\(key.base64URL)")!
    }

    public static func key(from url: URL) -> HouseKey? {
        guard url.scheme?.lowercased() == scheme, url.host?.lowercased() == host,
              let fragment = url.fragment, !fragment.isEmpty
        else { return nil }
        return HouseKey(base64URL: fragment)
    }

    /// Para un enlace pegado a mano: admite espacios y saltos de línea alrededor.
    public static func key(from text: String) -> HouseKey? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: trimmed) else { return nil }
        return key(from: url)
    }
}

enum Base64URL {
    static func encode(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    static func decode(_ text: String) -> Data? {
        guard text.allSatisfy({ $0.isLetter && $0.isASCII || $0.isNumber && $0.isASCII || $0 == "-" || $0 == "_" })
        else { return nil }
        var base64 = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while base64.count % 4 != 0 { base64 += "=" }
        return Data(base64Encoded: base64)
    }
}
