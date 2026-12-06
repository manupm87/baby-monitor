import Foundation
import Network
import Testing
@testable import BabyMonitorKit

/// A real camera and viewer over `localhost` (no Bonjour).
@Suite(.serialized) struct ChannelTests {
    final class Box<T>: @unchecked Sendable {
        var value: T
        init(_ value: T) { self.value = value }
    }

    /// Starts a camera that answers `hello` and replies to what it receives, and connects a viewer.
    func connect(viewerKey: HouseKey, cameraKey: HouseKey) async throws
        -> (received: [Message], viewerClose: ChannelError??, cameraClose: ChannelError??)
    {
        let queue = DispatchQueue(label: "test")
        let advertiser = CameraAdvertiser(house: cameraKey, bonjour: false, callbackQueue: queue)
        let cameraClose = Box<ChannelError??>(nil)
        let cameraChannels = Box<[ControlChannel]>([])
        let port: UInt16 = try await withCheckedThrowingContinuation { continuation in
            advertiser.onState = { state in
                switch state {
                case let .advertising(port): continuation.resume(returning: port)
                case let .failed(error): continuation.resume(throwing: ChannelError.network(error))
                case .duplicate: break
                }
                advertiser.onState = nil
            }
            advertiser.onChannel = { channel in
                cameraChannels.value.append(channel)
                channel.onMessage = { message in
                    if case .hello = message { channel.send(.hello(Hello(role: .camera, id: "cam"))) }
                    if case let .night(on) = message { channel.send(.beat(Beat(streaming: true, viewers: 1, night: on))) }
                }
                channel.onClose = { cameraClose.value = .some($0) }
                channel.start()
            }
            advertiser.start()
        }
        defer { advertiser.stop() }

        let received = Box<[Message]>([])
        let viewerClose: ChannelError?? = await withCheckedContinuation { continuation in
            let viewer = ControlChannel(
                to: .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: port)!),
                house: viewerKey, role: .viewer, callbackQueue: queue
            )
            viewer.onMessage = { message in
                received.value.append(message)
                if case .hello = message { viewer.send(.night(on: true)) }
                if case .beat = message { viewer.close(sayingBye: true) }
            }
            viewer.onClose = { continuation.resume(returning: .some($0)) }
            viewer.send(.hello(Hello(role: .viewer, id: "v")))  // before it's ready: waits in the queue
            viewer.start()
        }
        try await Task.sleep(for: .milliseconds(200))
        return (received.value, viewerClose, cameraClose.value)
    }

    @Test func sameHouseTalks() async throws {
        let key = HouseKey.random()
        let result = try await connect(viewerKey: key, cameraKey: key)
        #expect(result.received == [
            .hello(Hello(role: .camera, id: "cam")),
            .beat(Beat(streaming: true, viewers: 1, night: true)),
        ])
        #expect(result.viewerClose == .some(nil))
        #expect(result.cameraClose == .some(nil))
    }

    @Test func otherHouseIsRejected() async throws {
        let result = try await connect(viewerKey: .random(), cameraKey: .random())
        #expect(result.received.isEmpty)
        // The camera can't decrypt the viewer's `hello` and hangs up.
        #expect(result.cameraClose == .some(.badKey))
        #expect(result.viewerClose != nil)
    }
}
