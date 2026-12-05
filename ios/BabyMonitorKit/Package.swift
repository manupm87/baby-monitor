// swift-tools-version: 6.0
import PackageDescription

// Lo que no toca la cámara ni WebRTC: emparejamiento, protocolo, cifrado, red local.
// Corre en macOS para que `swift test` no necesite un iPhone.
let package = Package(
    name: "BabyMonitorKit",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "BabyMonitorKit", targets: ["BabyMonitorKit"])],
    targets: [
        .target(name: "BabyMonitorKit"),
        .testTarget(name: "BabyMonitorKitTests", dependencies: ["BabyMonitorKit"]),
    ]
)
