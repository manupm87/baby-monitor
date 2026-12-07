import Foundation

/// Version of the control channel protocol (`docs/protocol.md`).
public let protocolVersion = 1

public enum Role: String, Codable, Sendable {
    case camera
    case viewer
}

public struct Hello: Equatable, Sendable {
    public var role: Role
    /// Device identifier: the same on every connection.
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

/// What the camera tells each viewer every 2 s.
public struct Beat: Equatable, Sendable {
    public var streaming: Bool
    /// Sends video as well as sound. False while the camera app is in the background or the phone is
    /// locked: iOS doesn't allow using the camera then, but the microphone keeps working.
    public var video: Bool
    public var viewers: Int
    /// Night mode as actually applied, not as requested.
    public var night: Bool
    /// Why it isn't streaming, or has no picture: human text in the camera's language. A fallback for
    /// viewers that don't know `cause`.
    public var reason: String?
    /// The same explanation as a stable code (`CameraIssue.rawValue`), for the viewer to show in its own
    /// language. It may be a code this version doesn't know: then show `reason`.
    public var cause: String?
    /// The lullaby playing on the camera (`Lullaby.rawValue`), if any.
    public var lullaby: String?
    /// The camera's battery level, 0–100; nil if unknown.
    public var battery: Int?
    /// The camera is plugged in (charging or full); nil if unknown.
    public var charging: Bool?
    /// How hot the camera is (`ThermalState.rawValue`); nil if unknown. It may be a code this version
    /// doesn't know: then it's unknown too (`thermalState` is nil).
    public var thermal: String?

    public init(
        streaming: Bool, video: Bool = true, viewers: Int, night: Bool, reason: String? = nil, cause: String? = nil,
        lullaby: String? = nil, battery: Int? = nil, charging: Bool? = nil, thermal: String? = nil
    ) {
        self.streaming = streaming
        self.video = video
        self.viewers = viewers
        self.night = night
        self.reason = reason
        self.cause = cause
        self.lullaby = lullaby
        self.battery = battery
        self.charging = charging
        self.thermal = thermal
    }

    /// `cause` as a known issue, or nil if missing or unknown to this version.
    public var issue: CameraIssue? { cause.flatMap(CameraIssue.init(rawValue:)) }

    /// `thermal` as a known state, or nil if missing or unknown to this version.
    public var thermalState: ThermalState? { thermal.flatMap(ThermalState.init(rawValue:)) }

    /// At or below this battery level, without a charger, the viewer warns.
    public static let lowBattery = 20
    /// At or below this one it also notifies, even in the background.
    public static let criticalBattery = 10

    /// The camera's battery is low (≤ `lowBattery`) and it isn't plugged in. An unknown level never is.
    public var batteryLow: Bool { isDraining(below: Self.lowBattery) }
    /// The camera's battery is about to run out (≤ `criticalBattery`) and it isn't plugged in.
    public var batteryCritical: Bool { isDraining(below: Self.criticalBattery) }
    /// The camera is too hot (`serious` or `critical`).
    public var overheating: Bool { thermalState?.isHot ?? false }

    /// The camera phone needs the parent: low battery without a charger, or too hot.
    public var needsAttention: Bool { batteryLow || overheating }

    private func isDraining(below level: Int) -> Bool {
        guard let battery else { return false }
        return battery <= level && charging != true
    }
}

/// How hot the camera phone is. The raw value is the wire code in the heartbeat's `thermal`
/// (`docs/protocol.md`, "Camera telemetry").
public enum ThermalState: String, CaseIterable, Sendable {
    /// Normal.
    case nominal
    /// Slightly warm: nothing to do.
    case fair
    /// Hot: the phone is slowing down.
    case serious
    /// Very hot: the camera may stop any moment.
    case critical

    /// Hot enough to warn the parent.
    public var isHot: Bool { self == .serious || self == .critical }
}

/// Why the camera sends no sound or no picture. The raw value is the wire code in the heartbeat's
/// `cause` (`docs/protocol.md`); each viewer shows it in its own language.
public enum CameraIssue: String, CaseIterable, Sendable {
    /// The camera app is in the background or the phone is locked.
    case background
    /// Another app is using the camera.
    case cameraInUse = "camera-in-use"
    /// The camera app shares the screen with another app.
    case splitView = "split-view"
    /// The phone is too hot to use the camera.
    case overheated
    /// Another interruption.
    case cameraInterrupted = "camera-interrupted"
    /// The app isn't allowed to use the camera.
    case cameraDenied = "camera-denied"
    /// The device has no camera.
    case noCamera = "no-camera"
    /// The camera couldn't be opened.
    case cameraUnavailable = "camera-unavailable"
    /// The camera failed while running; it's being reopened.
    case cameraFailed = "camera-failed"
    /// A call or another app has the microphone.
    case microphoneInterrupted = "microphone-interrupted"
}

/// What can play on the camera. The raw value is the wire identifier.
public enum Lullaby: String, CaseIterable, Sendable {
    case brahms
    case twinkle
    case moonlight
    case noise
    // The names shown on screen live in the app (`Lullaby.localizedTitle`), where they are localized.
}

/// Control channel messages. On the wire: JSON with the type in `t`.
public enum Message: Equatable, Sendable {
    case hello(Hello)
    case offer(sdp: String)
    case answer(sdp: String)
    case candidate(Candidate)
    case beat(Beat)
    case night(on: Bool)
    /// Ask the camera to play a lullaby (its `rawValue`), or stop it with `nil`.
    case lullaby(String?)
    /// A small photo from the camera (JPEG), for the viewer's Live Activity. Without data, the viewer
    /// is asking for one; the camera replies with one.
    case snapshot(Data?)
    case bye
    /// A type this version doesn't know: ignored, so that a newer version can add messages.
    case unknown(String)

    public func encoded() throws -> Data {
        var object: [String: Any] = [:]
        switch self {
        case let .hello(h):
            object = ["t": "hello", "role": h.role.rawValue, "id": h.id, "v": h.version]
        case let .offer(sdp):
            object = ["t": "offer", "sdp": sdp]
        case let .answer(sdp):
            object = ["t": "answer", "sdp": sdp]
        case let .candidate(c):
            object = ["t": "candidate", "sdp": c.sdp, "line": Int(c.sdpMLineIndex)]
            if let mid = c.sdpMid { object["mid"] = mid }
        case let .beat(b):
            object = ["t": "heartbeat", "streaming": b.streaming, "video": b.video, "viewers": b.viewers, "night": b.night]
            if let reason = b.reason { object["reason"] = reason }
            if let cause = b.cause { object["cause"] = cause }
            if let lullaby = b.lullaby { object["lullaby"] = lullaby }
            if let battery = b.battery { object["battery"] = battery }
            if let charging = b.charging { object["charging"] = charging }
            if let thermal = b.thermal { object["thermal"] = thermal }
        case let .night(on):
            object = ["t": "night", "on": on]
        case let .lullaby(id):
            object = ["t": "lullaby"]
            if let id { object["id"] = id }
        case let .snapshot(jpeg):
            object = ["t": "photo"]
            if let jpeg { object["jpg"] = jpeg.base64EncodedString() }
        case .bye:
            object = ["t": "bye"]
        case let .unknown(type):
            object = ["t": type]
        }
        // Canonical form (`docs/protocol.md`): sorted keys, no whitespace, slashes not escaped.
        return try JSONSerialization.data(withJSONObject: object, options: [.sortedKeys, .withoutEscapingSlashes])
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
            // JSONSerialization yields NSNumber: a Bool would also pass as 0/1, so it's rejected, and so
            // is a number with a fractional part.
            guard let number = object[key] as? NSNumber, !number.isBool,
                  let value = Int(exactly: number.doubleValue)
            else { throw MessageError.malformed }
            return value
        }
        /// An optional field: missing or `null` is absent; anything else must have the right type.
        func isAbsent(_ key: String) -> Bool {
            object[key] == nil || object[key] is NSNull
        }
        func optionalString(_ key: String) throws -> String? {
            isAbsent(key) ? nil : try string(key)
        }
        func bool(_ key: String) throws -> Bool {
            guard let number = object[key] as? NSNumber, number.isBool else { throw MessageError.malformed }
            return number.boolValue
        }
        func optionalBool(_ key: String) throws -> Bool? {
            isAbsent(key) ? nil : try bool(key)
        }
        /// The battery level: an integer from 0 to 100, or absent.
        func percent(_ key: String) throws -> Int? {
            guard !isAbsent(key) else { return nil }
            let value = try int(key)
            guard (0...100).contains(value) else { throw MessageError.malformed }
            return value
        }

        switch type {
        case "hello":
            guard let role = Role(rawValue: try string("role")) else { throw MessageError.malformed }
            return .hello(Hello(role: role, id: try string("id"), version: try int("v")))
        case "offer":
            return .offer(sdp: try string("sdp"))
        case "answer":
            return .answer(sdp: try string("sdp"))
        case "candidate":
            let line = try int("line")
            guard let index = Int32(exactly: line) else { throw MessageError.malformed }
            return .candidate(Candidate(sdp: try string("sdp"), sdpMid: try optionalString("mid"), sdpMLineIndex: index))
        case "heartbeat":
            return .beat(Beat(
                streaming: try bool("streaming"),
                video: isAbsent("video") ? true : try bool("video"),
                viewers: try int("viewers"),
                night: try bool("night"),
                reason: try optionalString("reason"),
                cause: try optionalString("cause"),
                lullaby: try optionalString("lullaby"),
                battery: try percent("battery"),
                charging: try optionalBool("charging"),
                thermal: try optionalString("thermal")
            ))
        case "night":
            return .night(on: try bool("on"))
        case "lullaby":
            return .lullaby(try optionalString("id"))
        case "photo":
            guard let text = try optionalString("jpg") else { return .snapshot(nil) }
            guard let jpeg = Data(base64Encoded: text) else { throw MessageError.malformed }
            return .snapshot(jpeg)
        case "bye":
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
