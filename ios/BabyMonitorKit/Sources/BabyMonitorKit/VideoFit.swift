import CoreGraphics

/// Where the camera's picture goes on the viewer's screen, centered and never turned or stretched.
/// With both phones held the same way (both upright, or both sideways) it covers the whole screen,
/// with no bars: what's left over (a 16:9 picture on a longer screen) is cut off the sides, evenly.
/// Held differently (one upright, one sideways) it's shown whole, with bars: covering the screen
/// would cut most of it off.
public enum VideoFit {
    /// The picture's frame inside `bounds`; it sticks out of them when it covers the screen.
    /// With no picture yet (or an empty one), all of `bounds`.
    public static func frame(video: CGSize?, in bounds: CGRect) -> CGRect {
        guard let video, video.width > 0, video.height > 0, bounds.width > 0, bounds.height > 0 else { return bounds }
        let across = bounds.width / video.width, down = bounds.height / video.height
        // A square picture or a square screen isn't held either way: whole.
        let sameWay = (video.width - video.height) * (bounds.width - bounds.height) > 0
        let scale = sameWay ? max(across, down) : min(across, down)
        let size = CGSize(width: video.width * scale, height: video.height * scale)
        return CGRect(x: bounds.midX - size.width / 2, y: bounds.midY - size.height / 2,
                      width: size.width, height: size.height)
    }
}
