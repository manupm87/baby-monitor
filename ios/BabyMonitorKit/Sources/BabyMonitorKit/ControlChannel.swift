import Foundation
import Network

public enum ChannelError: Error, Equatable, Sendable {
    /// The other side doesn't speak this protocol (another program, or another preamble version).
    case protocolMismatch
    /// A message doesn't decrypt: the other side has a different house key.
    case badKey
    /// No valid message arrived within 10 s.
    case handshakeTimeout
    case frameTooLarge
    case network(String)
}

extension NWParameters {
    /// TCP without delays, with keepalive, and never over cellular data.
    public static var babyMonitor: NWParameters {
        let tcp = NWProtocolTCP.Options()
        tcp.noDelay = true
        tcp.enableKeepalive = true
        tcp.keepaliveIdle = 5
        tcp.keepaliveInterval = 2
        tcp.keepaliveCount = 3
        tcp.connectionTimeout = 10
        let parameters = NWParameters(tls: nil, tcp: tcp)
        parameters.includePeerToPeer = false
        parameters.prohibitedInterfaceTypes = [.cellular]
        return parameters
    }
}

/// Encrypted control channel between a camera and a viewer, over a TCP connection on the Wi-Fi.
///
/// On connecting, each side sends `BMN1` and 16 random bytes; after that, messages encrypted with
/// `SessionCrypto`. Messages sent before the other side's preamble arrives wait in a queue.
/// Calls to `onReady`, `onMessage` and `onClose` arrive on `callbackQueue`; `onClose` only once.
public final class ControlChannel: @unchecked Sendable {
    public static let magic = Data("BMN1".utf8)
    public static let nonceSize = 16
    public static let handshakeTimeout: TimeInterval = 10

    public let role: Role
    public var onReady: (() -> Void)?
    public var onMessage: ((Message) -> Void)?
    public var onClose: ((ChannelError?) -> Void)?

    private let connection: NWConnection
    private let house: HouseKey
    private let queue = DispatchQueue(label: "bm.control")
    private let callbackQueue: DispatchQueue
    private let myNonce: Data

    // Everything below is only touched on `queue`.
    private var crypto: SessionCrypto?
    private var preamble = Data()
    private var decoder = FrameDecoder()
    private var outbox: [Message] = []
    private var closed = false
    private var closing = false
    private var verified = false
    private var timeout: DispatchWorkItem?

    public init(connection: NWConnection, house: HouseKey, role: Role, callbackQueue: DispatchQueue = .main) {
        self.connection = connection
        self.house = house
        self.role = role
        self.callbackQueue = callbackQueue
        var bytes = Data(count: Self.nonceSize)
        bytes.withUnsafeMutableBytes { buffer in
            var generator = SystemRandomNumberGenerator()
            for i in buffer.indices { buffer[i] = UInt8.random(in: .min ... .max, using: &generator) }
        }
        myNonce = bytes
    }

    public convenience init(to endpoint: NWEndpoint, house: HouseKey, role: Role, callbackQueue: DispatchQueue = .main) {
        self.init(connection: NWConnection(to: endpoint, using: .babyMonitor), house: house, role: role,
                  callbackQueue: callbackQueue)
    }

    /// Address of the other side, if the connection knows it (for network diagnostics).
    public var remoteHost: String? {
        guard case let .hostPort(host, _)? = connection.currentPath?.remoteEndpoint else { return nil }
        switch host {
        case let .ipv4(address): return "\(address)"
        case let .ipv6(address): return "\(address)"
        case let .name(name, _): return name
        @unknown default: return nil
        }
    }

    public func start() {
        queue.async { [self] in
            connection.stateUpdateHandler = { [weak self] state in self?.handle(state) }
            let timer = DispatchWorkItem { [weak self] in self?.finish(.handshakeTimeout) }
            timeout = timer
            queue.asyncAfter(deadline: .now() + Self.handshakeTimeout, execute: timer)
            connection.start(queue: queue)
        }
    }

    public func send(_ message: Message) {
        queue.async { [self] in
            guard !closed, !closing else { return }
            if crypto == nil { outbox.append(message) } else { transmit(message) }
        }
    }

    /// Closes the channel. With `sayingBye`, it first sends `bye` (if the channel was already ready); from
    /// then on nothing else goes out or comes in, and it's cut at most 1 s later even if the send hasn't finished.
    public func close(sayingBye: Bool = false) {
        queue.async { [self] in
            guard !closed, !closing else { return }
            guard sayingBye, var crypto, let sealed = try? crypto.seal(Message.bye.encoded()) else {
                finish(nil)
                return
            }
            self.crypto = crypto
            closing = true
            connection.send(content: FrameCodec.encode(sealed), completion: .contentProcessed { [weak self] _ in
                self?.finish(nil)
            })
            queue.asyncAfter(deadline: .now() + 1) { [weak self] in self?.finish(nil) }
        }
    }

    // MARK: - On `queue`

    private func handle(_ state: NWConnection.State) {
        switch state {
        case .ready:
            connection.send(content: Self.magic + myNonce, completion: .contentProcessed { [weak self] error in
                if let error { self?.finish(.network("\(error)")) }
            })
            receive()
        case let .waiting(error), let .failed(error):
            // `waiting` on an outgoing connection: it can't reach (camera off, another network). Search again.
            finish(.network("\(error)"))
        case .cancelled:
            finish(nil)
        default:
            break
        }
    }

    private func receive() {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) { [weak self] data, _, isComplete, error in
            guard let self, !closed else { return }
            if let data, !data.isEmpty { ingest(data) }
            guard !closed else { return }
            if let error {
                finish(.network("\(error)"))
            } else if isComplete {
                finish(nil)
            } else {
                receive()
            }
        }
    }

    private func ingest(_ data: Data) {
        guard crypto == nil else {
            process(data)
            return
        }
        preamble.append(data)
        let needed = Self.magic.count + Self.nonceSize
        guard preamble.count >= needed else { return }
        let bytes = Data(preamble)  // indices from 0
        guard bytes.prefix(Self.magic.count) == Self.magic else {
            finish(.protocolMismatch)
            return
        }
        let theirs = bytes.subdata(in: Self.magic.count..<needed)
        guard theirs != myNonce else {
            finish(.protocolMismatch)  // someone is reflecting our own greeting back
            return
        }
        crypto = SessionCrypto(house: house, role: role, mine: myNonce, theirs: theirs)
        preamble = Data()
        let queued = outbox
        outbox = []
        queued.forEach(transmit)
        callbackQueue.async { self.onReady?() }
        if bytes.count > needed { process(bytes.subdata(in: needed..<bytes.count)) }
    }

    private func process(_ data: Data) {
        let frames: [Data]
        do {
            frames = try decoder.push(data)
        } catch {
            finish(.frameTooLarge)
            return
        }
        for frame in frames {
            guard !closed, !closing, var crypto else { return }
            guard let plaintext = try? crypto.open(frame) else {
                finish(.badKey)
                return
            }
            self.crypto = crypto
            if !verified {
                verified = true
                timeout?.cancel()
            }
            // An authentic message we can't parse is our own bug, not an attack: ignore it.
            guard let message = try? Message.decode(plaintext) else { continue }
            if case .unknown = message { continue }
            callbackQueue.async { self.onMessage?(message) }
        }
    }

    private func transmit(_ message: Message) {
        guard var crypto else { return }
        do {
            let sealed = try crypto.seal(message.encoded())
            self.crypto = crypto
            connection.send(content: FrameCodec.encode(sealed), completion: .contentProcessed { [weak self] error in
                if let error { self?.finish(.network("\(error)")) }
            })
        } catch {
            finish(.network("\(error)"))
        }
    }

    private func finish(_ error: ChannelError?) {
        dispatchPrecondition(condition: .onQueue(queue))
        guard !closed else { return }
        closed = true
        timeout?.cancel()
        outbox = []
        connection.stateUpdateHandler = nil
        connection.cancel()
        callbackQueue.async {
            self.onClose?(error)
            self.onReady = nil
            self.onMessage = nil
            self.onClose = nil
        }
    }
}
