import Foundation

/// Versión del protocolo del canal de control (`docs/protocolo.md`).
public let protocolVersion = 1

public enum Role: String, Codable, Sendable {
    case camera = "camara"
    case viewer = "espectador"
}

public struct Hello: Equatable, Sendable {
    public var role: Role
    /// Identificador del dispositivo: el mismo en cada conexión.
    public var id: String
    public var version: Int

    public init(role: Role, id: String, version: Int = protocolVersion) {
        self.role = role
        self.id = id
        self.version = version
    }
}

public struct Candidate: Equatable, Sendable {
    public var sdp: String
    public var sdpMid: String?
    public var sdpMLineIndex: Int32

    public init(sdp: String, sdpMid: String?, sdpMLineIndex: Int32) {
        self.sdp = sdp
        self.sdpMid = sdpMid
        self.sdpMLineIndex = sdpMLineIndex
    }
}

/// Lo que la cámara cuenta cada 2 s a cada espectador.
public struct Beat: Equatable, Sendable {
    public var streaming: Bool
    /// Emite imagen además de sonido. Falso con la app de la cámara en segundo plano o el móvil
    /// bloqueado: iOS no deja usar la cámara entonces, pero el micrófono sigue.
    public var video: Bool
    public var viewers: Int
    /// Modo noche aplicado de verdad, no el pedido.
    public var night: Bool
    /// Por qué no emite, si no emite.
    public var reason: String?
    /// La nana que suena en la cámara (`Lullaby.rawValue`), si suena alguna.
    public var lullaby: String?

    public init(streaming: Bool, video: Bool = true, viewers: Int, night: Bool, reason: String? = nil, lullaby: String? = nil) {
        self.streaming = streaming
        self.video = video
        self.viewers = viewers
        self.night = night
        self.reason = reason
        self.lullaby = lullaby
    }
}

/// Lo que puede sonar en la cámara. El identificador es el del cable.
public enum Lullaby: String, CaseIterable, Sendable {
    case brahms
    case estrellita
    case luna
    case ruido

    public var title: String {
        switch self {
        case .brahms: "Brahms"
        case .estrellita: "Estrellita"
        case .luna: "A la luz de la luna"
        case .ruido: "Ruido blanco"
        }
    }
}

/// Mensajes del canal de control. En el cable: JSON con el tipo en `t`.
public enum Message: Equatable, Sendable {
    case hello(Hello)
    case offer(sdp: String)
    case answer(sdp: String)
    case candidate(Candidate)
    case beat(Beat)
    case night(on: Bool)
    /// Pedir una nana a la cámara (su `rawValue`), o pararla con `nil`.
    case lullaby(String?)
    /// Una foto pequeña de la cámara (JPEG), para la Live Activity del espectador. Sin datos, el
    /// espectador la pide; la cámara contesta con una.
    case snapshot(Data?)
    case bye
    /// Un tipo que esta versión no conoce: se ignora, para que una versión nueva pueda añadir mensajes.
    case unknown(String)

    public func encoded() throws -> Data {
        var object: [String: Any] = [:]
        switch self {
        case let .hello(h):
            object = ["t": "hola", "rol": h.role.rawValue, "id": h.id, "v": h.version]
        case let .offer(sdp):
            object = ["t": "oferta", "sdp": sdp]
        case let .answer(sdp):
            object = ["t": "respuesta", "sdp": sdp]
        case let .candidate(c):
            object = ["t": "candidato", "sdp": c.sdp, "linea": Int(c.sdpMLineIndex)]
            if let mid = c.sdpMid { object["mid"] = mid }
        case let .beat(b):
            object = ["t": "latido", "emitiendo": b.streaming, "imagen": b.video, "espectadores": b.viewers, "noche": b.night]
            if let reason = b.reason { object["motivo"] = reason }
            if let lullaby = b.lullaby { object["nana"] = lullaby }
        case let .night(on):
            object = ["t": "noche", "on": on]
        case let .lullaby(id):
            object = ["t": "nana"]
            if let id { object["id"] = id }
        case let .snapshot(jpeg):
            object = ["t": "foto"]
            if let jpeg { object["jpg"] = jpeg.base64EncodedString() }
        case .bye:
            object = ["t": "adios"]
        case let .unknown(type):
            object = ["t": type]
        }
        return try JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])
    }

    public static func decode(_ data: Data) throws -> Message {
        guard let object = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let type = object["t"] as? String
        else { throw MessageError.malformed }

        func string(_ key: String) throws -> String {
            guard let value = object[key] as? String else { throw MessageError.malformed }
            return value
        }
        func int(_ key: String) throws -> Int {
            // JSONSerialization da NSNumber: un Bool también pasaría como 0/1, así que se descarta.
            guard let number = object[key] as? NSNumber, !number.isBool else { throw MessageError.malformed }
            return number.intValue
        }
        /// Un texto que puede faltar; si está, tiene que ser texto.
        func optionalString(_ key: String) throws -> String? {
            guard let value = object[key] else { return nil }
            guard let text = value as? String else { throw MessageError.malformed }
            return text
        }
        func bool(_ key: String) throws -> Bool {
            guard let number = object[key] as? NSNumber, number.isBool else { throw MessageError.malformed }
            return number.boolValue
        }

        switch type {
        case "hola":
            guard let role = Role(rawValue: try string("rol")) else { throw MessageError.malformed }
            return .hello(Hello(role: role, id: try string("id"), version: try int("v")))
        case "oferta":
            return .offer(sdp: try string("sdp"))
        case "respuesta":
            return .answer(sdp: try string("sdp"))
        case "candidato":
            let line = try int("linea")
            guard let index = Int32(exactly: line) else { throw MessageError.malformed }
            return .candidate(Candidate(sdp: try string("sdp"), sdpMid: object["mid"] as? String, sdpMLineIndex: index))
        case "latido":
            return .beat(Beat(
                streaming: try bool("emitiendo"),
                video: object["imagen"] == nil ? true : try bool("imagen"),
                viewers: try int("espectadores"),
                night: try bool("noche"),
                reason: object["motivo"] as? String,
                lullaby: try optionalString("nana")
            ))
        case "noche":
            return .night(on: try bool("on"))
        case "nana":
            return .lullaby(try optionalString("id"))
        case "foto":
            guard let text = try optionalString("jpg") else { return .snapshot(nil) }
            guard let jpeg = Data(base64Encoded: text) else { throw MessageError.malformed }
            return .snapshot(jpeg)
        case "adios":
            return .bye
        default:
            return .unknown(type)
        }
    }
}

public enum MessageError: Error {
    case malformed
}

private extension NSNumber {
    var isBool: Bool { CFGetTypeID(self) == CFBooleanGetTypeID() }
}
