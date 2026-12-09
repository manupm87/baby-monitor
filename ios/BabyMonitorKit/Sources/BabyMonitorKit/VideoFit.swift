import CoreGraphics

/// Where the camera's picture goes on the viewer's screen: whole, as large as it fits, centered.
/// The two phones can be held differently (one upright, one sideways), so the picture is never
/// cropped to fill the screen: bars instead, and turning the viewer's phone makes it bigger.
public enum VideoFit {
    /// The picture's frame inside `bounds`. With no picture yet (or an empty one), all of `bounds`.
    public static func frame(video: CGSize?, in bounds: CGRect) -> CGRect {
        guard let video, video.width > 0, video.height > 0, bounds.width > 0, bounds.height > 0 else { return bounds }
        let scale = min(bounds.width / video.width, bounds.height / video.height)
        let size = CGSize(width: video.width * scale, height: video.height * scale)
        return CGRect(x: bounds.midX - size.width / 2, y: bounds.midY - size.height / 2,
                      width: size.width, height: size.height)
    }
}
