// swift-tools-version: 6.0
import PackageDescription

// Everything that doesn't touch the camera or WebRTC: pairing, protocol, encryption, local network.
// Runs on macOS so that `swift test` doesn't need an iPhone.
let package = Package(
    name: "BabyMonitorKit",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "BabyMonitorKit", targets: ["BabyMonitorKit"])],
    targets: [
        .target(name: "BabyMonitorKit"),
        .testTarget(name: "BabyMonitorKitTests", dependencies: ["BabyMonitorKit"]),
    ]
)
