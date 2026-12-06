// Renders the Nana app icon from the same geometry as public/favicon.svg (64-unit grid):
// the iOS icon (light, dark and tinted, 1024 px) and the web's apple-touch-icon (180 px).
//
//   swiftc -O scripts/icon/render-icon.swift -o /tmp/render-icon && /tmp/render-icon <out-dir>
//
// Then copy icon-1024*.png to ios/BabyMonitor/Assets.xcassets/AppIcon.appiconset/ and
// apple-touch-icon.png to public/.
import CoreGraphics
import CoreImage
import Foundation
import ImageIO
import UniformTypeIdentifiers

enum Variant: String { case light, dark, tinted }

let amber = CGColor(srgbRed: 0xf4/255, green: 0xb5/255, blue: 0x6a/255, alpha: 1)
let night = CGColor(srgbRed: 0x16/255, green: 0x13/255, blue: 0x1d/255, alpha: 1)
let white = CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1)

// Crescent = disc (31,33) r18 minus ellipse (38.3,27) 16.7×18, in SVG units (y down).
func ellipses(scale s: CGFloat, offset: CGPoint) -> (disc: CGRect, cut: CGRect) {
    func r(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat) -> CGRect {
        CGRect(x: (x + offset.x) * s, y: (y + offset.y) * s, width: w * s, height: h * s)
    }
    return (r(31 - 18, 33 - 18, 36, 36), r(38.3 - 16.7, 27 - 18, 33.4, 36))
}

/// The crescent alone on a transparent layer (a CGImage in normal, y-up image space).
func crescentLayer(size: Int, scale: CGFloat, offset: CGPoint, color: CGColor) -> CGImage {
    let side = CGFloat(size)
    let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                        space: CGColorSpace(name: CGColorSpace.sRGB)!,
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.translateBy(x: 0, y: side); ctx.scaleBy(x: 1, y: -1)
    let e = ellipses(scale: scale, offset: offset)
    ctx.setFillColor(color); ctx.fillEllipse(in: e.disc)
    ctx.setBlendMode(.clear); ctx.fillEllipse(in: e.cut)
    return ctx.makeImage()!
}

// Optical centre: centroid of the crescent area, sampled on a grid.
func centroid() -> CGPoint {
    var sx = 0.0, sy = 0.0, n = 0.0
    var minX = 64.0, maxX = 0.0, minY = 64.0, maxY = 0.0
    var y = 0.0
    while y < 64 { var x = 0.0
        while x < 64 {
            let inDisc = pow(x - 31, 2) + pow(y - 33, 2) <= 18 * 18
            let inCut = pow((x - 38.3) / 16.7, 2) + pow((y - 27) / 18, 2) <= 1
            if inDisc && !inCut { sx += x; sy += y; n += 1
                minX = min(minX, x); maxX = max(maxX, x); minY = min(minY, y); maxY = max(maxY, y) }
            x += 0.05 }
        y += 0.05 }
    // Halfway between the area centroid and the bounding-box centre reads as optically centred.
    return CGPoint(x: (sx / n + (minX + maxX) / 2) / 2, y: (sy / n + (minY + maxY) / 2) / 2)
}

func render(size: Int, variant: Variant, to url: URL) {
    let side = CGFloat(size)
    let s = side / 64
    let c = centroid()
    // Centre the crescent optically, a touch larger than in the favicon.
    let zoom: CGFloat = 1.12
    let offset = CGPoint(x: 32 / zoom - c.x, y: 32 / zoom - c.y)
    let space = CGColorSpace(name: CGColorSpace.sRGB)!
    let ctx = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                        space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    // Flip to SVG coordinates (y down).
    ctx.translateBy(x: 0, y: side); ctx.scaleBy(x: 1, y: -1)
    if variant == .light { ctx.setFillColor(night); ctx.fill(CGRect(x: 0, y: 0, width: side, height: side)) }
    let fill = variant == .tinted ? white : amber
    let layer = crescentLayer(size: size, scale: s * zoom, offset: offset, color: fill)
    let full = CGRect(x: 0, y: 0, width: side, height: side)
    // Soft glow: the crescent itself, blurred, so it fades instead of being clipped by a hard circle.
    let ci = CIImage(cgImage: layer)
    let blurred = ci.clampedToExtent().applyingGaussianBlur(sigma: Double(side) * 0.07).cropped(to: ci.extent)
    let glow = CIContext().createCGImage(blurred, from: ci.extent)!
    ctx.saveGState()
    ctx.translateBy(x: 0, y: side); ctx.scaleBy(x: 1, y: -1) // back to image space for draw()
    ctx.setAlpha(variant == .tinted ? 0.35 : 0.6)
    ctx.draw(glow, in: full)
    ctx.setAlpha(1)
    ctx.draw(layer, in: full)
    ctx.restoreGState()

    let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)!
    var image = ctx.makeImage()!
    if variant == .light { // App Store icon: no alpha channel.
        let opaque = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                               space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
        opaque.draw(image, in: CGRect(x: 0, y: 0, width: side, height: side))
        image = opaque.makeImage()!
    }
    CGImageDestinationAddImage(dest, image, nil)
    CGImageDestinationFinalize(dest)
}

let out = URL(fileURLWithPath: CommandLine.arguments[1])
render(size: 1024, variant: .light, to: out.appendingPathComponent("icon-1024.png"))
render(size: 1024, variant: .dark, to: out.appendingPathComponent("icon-1024-dark.png"))
render(size: 1024, variant: .tinted, to: out.appendingPathComponent("icon-1024-tinted.png"))
render(size: 180, variant: .light, to: out.appendingPathComponent("apple-touch-icon.png"))
