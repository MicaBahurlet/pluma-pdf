// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "Pluma",
    defaultLocalization: "en",
    platforms: [.macOS(.v14)],
    products: [
        .executable(name: "Pluma", targets: ["PlumaApp"]),
        .library(name: "PlumaCore", targets: ["PlumaCore"]),
    ],
    targets: [
        .target(name: "PlumaCore", path: "Sources/Core"),
        .executableTarget(
            name: "PlumaApp",
            dependencies: ["PlumaCore"],
            path: "Sources/App",
            resources: [.process("Resources")]
        ),
        .testTarget(name: "PlumaCoreTests", dependencies: ["PlumaCore"], path: "Tests/CoreTests"),
    ]
)
