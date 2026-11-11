import AppKit
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

private struct Orb {
    let x: CGFloat
    let y: CGFloat
    let radius: CGFloat
    let color: NSColor
    let strength: CGFloat
}

private let width = 1290
private let height = 2796

private func makeImage(isDark: Bool) -> Data {
    guard let context = CGContext(
        data: nil,
        width: width,
        height: height,
        bitsPerComponent: 8,
        bytesPerRow: width * 4,
        space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
    ) else {
        fatalError("Unable to create launch background")
    }

    let bounds = CGRect(x: 0, y: 0, width: width, height: height)

    let background = isDark
        ? NSColor(red: 0.12, green: 0.114, blue: 0.11, alpha: 1)
        : NSColor(red: 0.984, green: 0.98, blue: 0.95, alpha: 1)
    context.setFillColor(background.cgColor)
    context.fill(bounds)

    let orbs: [Orb]
    if isDark {
        orbs = [
            Orb(x: 0.2, y: 0.82, radius: 0.54, color: NSColor(red: 0.54, green: 0.39, blue: 0.41, alpha: 1), strength: 0.3),
            Orb(x: 0.82, y: 0.68, radius: 0.48, color: NSColor(red: 0.56, green: 0.47, blue: 0.37, alpha: 1), strength: 0.27),
            Orb(x: 0.3, y: 0.28, radius: 0.58, color: NSColor(red: 0.48, green: 0.35, blue: 0.41, alpha: 1), strength: 0.29),
            Orb(x: 0.78, y: 0.2, radius: 0.46, color: NSColor(red: 0.4, green: 0.34, blue: 0.42, alpha: 1), strength: 0.26),
            Orb(x: 0.52, y: 0.5, radius: 0.36, color: NSColor(red: 0.51, green: 0.45, blue: 0.37, alpha: 1), strength: 0.21),
        ]
    } else {
        orbs = [
            Orb(x: 0.2, y: 0.82, radius: 0.54, color: NSColor(red: 1, green: 0.58, blue: 0.38, alpha: 1), strength: 0.18),
            Orb(x: 0.82, y: 0.68, radius: 0.48, color: NSColor(red: 0.98, green: 0.76, blue: 0.34, alpha: 1), strength: 0.14),
            Orb(x: 0.3, y: 0.28, radius: 0.58, color: NSColor(red: 0.96, green: 0.39, blue: 0.47, alpha: 1), strength: 0.15),
            Orb(x: 0.78, y: 0.2, radius: 0.46, color: NSColor(red: 0.66, green: 0.36, blue: 0.62, alpha: 1), strength: 0.085),
            Orb(x: 0.52, y: 0.5, radius: 0.36, color: NSColor(red: 0.96, green: 0.54, blue: 0.3, alpha: 1), strength: 0.09),
        ]
    }

    for orb in orbs {
        let center = CGPoint(x: CGFloat(width) * orb.x, y: CGFloat(height) * orb.y)
        let radius = CGFloat(height) * orb.radius
        let colors = [
            orb.color.withAlphaComponent(orb.strength).cgColor,
            orb.color.withAlphaComponent(orb.strength * 0.48).cgColor,
            orb.color.withAlphaComponent(orb.strength * 0.12).cgColor,
            orb.color.withAlphaComponent(0).cgColor,
        ] as CFArray
        let locations: [CGFloat] = [0, 0.38, 0.72, 1]
        guard let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: locations) else { continue }
        context.drawRadialGradient(
            gradient,
            startCenter: center,
            startRadius: 0,
            endCenter: center,
            endRadius: radius,
            options: [.drawsAfterEndLocation]
        )
    }

    let dotColor = isDark
        ? NSColor(white: 1, alpha: 0.15)
        : NSColor(white: 0, alpha: 0.045)
    context.setFillColor(dotColor.cgColor)
    for x in stride(from: CGFloat(22), through: CGFloat(width), by: 76) {
        for y in stride(from: CGFloat(22), through: CGFloat(height), by: 76) {
            context.fillEllipse(in: CGRect(x: x, y: y, width: 10, height: 10))
        }
    }

    let data = NSMutableData()
    guard let image = context.makeImage(),
          let destination = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil) else {
        fatalError("Unable to encode launch background")
    }
    CGImageDestinationAddImage(destination, image, nil)
    guard CGImageDestinationFinalize(destination) else { fatalError("Unable to finalize launch background") }
    return data as Data
}

guard CommandLine.arguments.count == 2 else {
    fatalError("Pass the Splash.imageset directory")
}

let directory = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let light = makeImage(isDark: false)
let dark = makeImage(isDark: true)

for name in ["splash-light.png"] {
    try light.write(to: directory.appendingPathComponent(name), options: .atomic)
}
for name in ["splash-dark.png"] {
    try dark.write(to: directory.appendingPathComponent(name), options: .atomic)
}
