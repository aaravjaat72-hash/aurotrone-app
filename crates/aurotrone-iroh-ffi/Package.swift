// swift-tools-version: 6.3

import PackageDescription

/// Build scripts/build-apple.sh first. The binary is intentionally not checked in;
/// a missing artifact is a build prerequisite, never a transport fallback.
let package = Package(
    name: "AurotroneIroh",
    platforms: [.macOS(.v15), .iOS(.v18)],
    products: [
        .library(name: "AurotroneIroh", targets: ["AurotroneIroh"]),
    ],
    targets: [
        .binaryTarget(
            name: "AurotroneIrohFFI",
            path: "dist/apple/AurotroneIrohFFI.xcframework"),
        .target(
            name: "AurotroneIroh",
            dependencies: ["AurotroneIrohFFI"],
            path: "generated",
            exclude: ["ai", "AurotroneIrohFFI.h", "AurotroneIrohFFI.modulemap"],
            sources: ["AurotroneIroh.swift"],
            linkerSettings: [
                .linkedFramework("Security"),
                .linkedFramework("SystemConfiguration"),
                .linkedFramework("Network"),
                .linkedFramework("CoreWLAN", .when(platforms: [.macOS])),
            ]),
        .testTarget(
            name: "AurotroneIrohTests",
            dependencies: ["AurotroneIroh"],
            path: "swift-tests"),
    ])
