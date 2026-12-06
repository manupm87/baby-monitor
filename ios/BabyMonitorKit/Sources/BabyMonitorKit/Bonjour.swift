import Foundation
import Network

public let bonjourServiceType = "_babymonitor._tcp"

/// The camera listens on a TCP port and advertises it over Bonjour under its house's name.
/// Each incoming connection arrives through `onChannel` not yet started: the receiver sets its
/// callbacks and calls `start()`.
public final class CameraAdvertiser: @unchecked Sendable {
    public enum State: Equatable, Sendable {
        case advertising(port: UInt16)
        /// Bonjour had to rename the service: there's already another camera with the same QR code.
        case duplicate
        case failed(String)
    }

    public var onChannel: ((ControlChannel) -> Void)?
    public var onState: ((State) -> Void)?

    private let house: HouseKey
    private let bonjour: Bool
    private let port: NWEndpoint.Port
    private let queue = DispatchQueue(label: "bm.advertiser")
    private let callbackQueue: DispatchQueue
    private var listener: NWListener?
    private var stopped = false

    /// `bonjour: false` and a fixed port are for tests over `localhost`.
    public init(house: HouseKey, bonjour: Bool = true, port: NWEndpoint.Port = .any,
                callbackQueue: DispatchQueue = .main) {
        self.house = house
        self.bonjour = bonjour
        self.port = port
        self.callbackQueue = callbackQueue
    }

    public func start() {
        queue.async { [self] in
            stopped = false
            guard listener == nil else { return }
            let listener: NWListener
            do {
                listener = try NWListener(using: .babyMonitor, on: port)
            } catch {
                report(.failed("\(error)"))
                return
            }
            if bonjour {
                listener.service = NWListener.Service(name: house.serviceName, type: bonjourServiceType)
            }
            let expected = house.serviceName
            listener.serviceRegistrationUpdateHandler = { [weak self] change in
                if case let .add(endpoint) = change, case let .service(name, _, _, _) = endpoint, name != expected {
                    self?.report(.duplicate)
                }
            }
            listener.stateUpdateHandler = { [weak self, weak listener] state in
                switch state {
                case .ready:
                    if let port = listener?.port?.rawValue { self?.report(.advertising(port: port)) }
                case let .failed(error):
                    // Happens after a suspension or a network change: it starts listening again on its own.
                    self?.report(.failed("\(error)"))
                    self?.restart(after: 2)
                default:
                    break
                }
            }
            listener.newConnectionHandler = { [weak self] connection in
                guard let self else {
                    connection.cancel()
                    return
                }
                let channel = ControlChannel(connection: connection, house: house, role: .camera,
                                             callbackQueue: callbackQueue)
                callbackQueue.async { self.onChannel?(channel) }
            }
            self.listener = listener
            listener.start(queue: queue)
        }
    }

    public func stop() {
        queue.async { [self] in
            stopped = true
            listener?.cancel()
            listener = nil
        }
    }

    /// Listens again if the listener has died (on returning to the foreground, for example).
    public func ensureListening() {
        queue.async { [self] in
            guard !stopped else { return }
            if let listener, case .failed = listener.state {
                self.listener = nil
                listener.cancel()
            }
            if listener == nil { start() }
        }
    }

    private func restart(after delay: TimeInterval) {
        queue.async { [self] in
            listener?.cancel()
            listener = nil
            queue.asyncAfter(deadline: .now() + delay) { [weak self] in
                guard let self, !stopped else { return }
                start()
            }
        }
    }

    private func report(_ state: State) {
        callbackQueue.async { self.onState?(state) }
    }
}

/// The viewer browses Bonjour for its house's service.
public final class CameraFinder: @unchecked Sendable {
    public enum Problem: Equatable, Sendable {
        /// iOS doesn't let the app use the local network (permission denied in Settings).
        case localNetworkDenied
        case failed(String)
    }

    public var onFound: ((NWEndpoint) -> Void)?
    public var onProblem: ((Problem) -> Void)?

    private let house: HouseKey
    private let queue = DispatchQueue(label: "bm.finder")
    private let callbackQueue: DispatchQueue
    private var browser: NWBrowser?

    public init(house: HouseKey, callbackQueue: DispatchQueue = .main) {
        self.house = house
        self.callbackQueue = callbackQueue
    }

    public func start() {
        queue.async { [self] in
            guard browser == nil else { return }
            let browser = NWBrowser(for: .bonjour(type: bonjourServiceType, domain: nil), using: .babyMonitor)
            let expected = house.serviceName
            browser.browseResultsChangedHandler = { [weak self] results, _ in
                guard let self else { return }
                for result in results {
                    if case let .service(name, _, _, _) = result.endpoint, name == expected {
                        let endpoint = result.endpoint
                        callbackQueue.async { self.onFound?(endpoint) }
                        return
                    }
                }
            }
            browser.stateUpdateHandler = { [weak self] state in
                switch state {
                case let .waiting(error), let .failed(error):
                    // kDNSServiceErr_PolicyDenied: the user hasn't granted local network permission.
                    if case let .dns(code) = error, code == -65570 {
                        self?.report(.localNetworkDenied)
                    } else if case .failed = state {
                        self?.report(.failed("\(error)"))
                    }
                default:
                    break
                }
            }
            self.browser = browser
            browser.start(queue: queue)
        }
    }

    public func stop() {
        queue.async { [self] in
            browser?.cancel()
            browser = nil
        }
    }

    private func report(_ problem: Problem) {
        callbackQueue.async { self.onProblem?(problem) }
    }
}
