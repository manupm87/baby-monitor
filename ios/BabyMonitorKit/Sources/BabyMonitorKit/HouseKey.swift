import CryptoKit
import Foundation

/// The house key: 32 random bytes the camera creates, carried in the QR code.
/// It identifies the camera's Bonjour service and encrypts the control channel.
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

    /// Bonjour service name: `bm-` and the first 8 bytes of `HMAC(key, "service")`.
    /// The network sees the name, not the key, and two houses on the same Wi-Fi don't mix.
    public var serviceName: String {
        let mac = HMAC<SHA256>.authenticationCode(for: Data("service".utf8), using: symmetricKey)
        return "bm-" + Data(mac).prefix(8).map { String(format: "%02x", $0) }.joined()
    }

    public var base64URL: String { Base64URL.encode(data) }

    public init?(base64URL text: String) {
        guard let bytes = Base64URL.decode(text) else { return nil }
        self.init(data: bytes)
    }
}

/// The QR link: `babymonitor://home#<key in base64url>`.
/// The key goes in the fragment, as on the web.
public enum PairingLink {
    public static let scheme = "babymonitor"
    public static let host = "home"

    public static func url(for key: HouseKey) -> URL {
        URL(string: "\(scheme)://\(host)#\(key.base64URL)")!
    }

    public static func key(from url: URL) -> HouseKey? {
        guard url.scheme?.lowercased() == scheme, url.host?.lowercased() == host,
              let fragment = url.fragment, !fragment.isEmpty
        else { return nil }
        return HouseKey(base64URL: fragment)
    }

    /// For a link pasted by hand: allows surrounding spaces and line breaks.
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
