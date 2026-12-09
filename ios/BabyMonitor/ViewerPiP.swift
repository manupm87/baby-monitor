import AVKit
import os
import UIKit
import WebRTC

/// The camera's picture: on the viewer screen and, when leaving the app, in a floating window
/// (Picture in Picture). The window is the one for video calls: live picture, its X to close it and
/// the button to come back, and none of a player's controls (pause, skip back and forward), which
/// mean nothing here.
/// Each has its own AVSampleBufferDisplayLayer, which iOS keeps drawing with the app in the
/// background, and both get every frame. The camera sends the picture already rotated
/// (`PeerLink.withoutRotationFlag`): the layers don't rotate.
/// On screen `VideoStage` places the picture: covering the screen when both phones are held the
/// same way, whole when they aren't. The floating window takes the picture's own shape: upright or
/// sideways like the camera.
@MainActor
final class ViewerPiP: NSObject, AVPictureInPictureControllerDelegate {
    private nonisolated static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "video")

    /// The view that draws the video; the viewer screen puts it where it belongs.
    let view = SampleView()
    /// The floating window's contents: the same picture, filling it.
    private let floating = SampleView()
    private let window = AVPictureInPictureVideoCallViewController()
    private let feeder = SampleFeeder()
    private var controller: AVPictureInPictureController?
    private var track: RTCVideoTrack?

    override init() {
        super.init()
        feeder.layers = [view.sampleLayer, floating.sampleLayer]
        feeder.onSize = { [weak self] size in
            Task { @MainActor in
                self?.view.videoSize = size
                // The floating window takes this shape, also while it's showing.
                self?.window.preferredContentSize = size
            }
        }
        window.preferredContentSize = CGSize(width: 1080, height: 1920)
        window.view.backgroundColor = .black
        floating.frame = window.view.bounds
        floating.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        window.view.addSubview(floating)
        guard AVPictureInPictureController.isPictureInPictureSupported() else { return }
        let source = AVPictureInPictureController.ContentSource(activeVideoCallSourceView: view,
                                                                contentViewController: window)
        let controller = AVPictureInPictureController(contentSource: source)
        controller.canStartPictureInPictureAutomaticallyFromInline = true
        controller.delegate = self
        self.controller = controller
    }

    /// The incoming video track (or none): the picture stays on the last frame.
    func attach(_ track: RTCVideoTrack?) {
        guard track !== self.track else { return }
        self.track?.remove(feeder)
        track?.add(feeder)
        self.track = track
    }

    /// "No signal" (or nothing) in place of the picture, on screen and in the floating window.
    func setNotice(_ text: String?) {
        feeder.notice = text
    }

    /// Back in the app some other way (the Live Activity, the icon): the floating window isn't needed.
    func appBecameActive() {
        guard let controller, controller.isPictureInPictureActive else { return }
        controller.stopPictureInPicture()
    }

    func stop() {
        controller?.stopPictureInPicture()
        attach(nil)
    }

    // MARK: AVPictureInPictureControllerDelegate

    nonisolated func pictureInPictureController(_ controller: AVPictureInPictureController,
                                                failedToStartPictureInPictureWithError error: Error) {
        Self.log.error("PiP: \(error.localizedDescription, privacy: .public)")
    }

    nonisolated func pictureInPictureControllerDidStartPictureInPicture(_ controller: AVPictureInPictureController) {
        Self.log.info("PiP started")
    }
}

/// A view whose layer is an AVSampleBufferDisplayLayer that fills the view. On the viewer screen,
/// whoever holds it (`VideoStage`) gives it the picture's shape.
final class SampleView: UIView {
    override class var layerClass: AnyClass { AVSampleBufferDisplayLayer.self }
    var sampleLayer: AVSampleBufferDisplayLayer { layer as! AVSampleBufferDisplayLayer }

    /// The size of the picture that's arriving, already rotated: wide if the camera is sideways,
    /// tall if it's upright. It changes when the camera is turned.
    var videoSize: CGSize? {
        didSet {
            if videoSize != oldValue { onVideoSize?() }
        }
    }
    /// The picture's size changed: whoever holds the view places it again.
    var onVideoSize: (() -> Void)?

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .black
        // The view already has the picture's shape; until it does (the camera was turned), bars rather than a stretch.
        sampleLayer.videoGravity = .resizeAspect
        clipsToBounds = true
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }
}

/// Passes each WebRTC frame to the layers to show it right away. Called on the WebRTC thread.
/// With a notice it passes the notice instead.
final class SampleFeeder: NSObject, RTCVideoRenderer, @unchecked Sendable {
    private static let noticeBackground = UIColor(red: 0xd9 / 255, green: 0x3a / 255, blue: 0x40 / 255, alpha: 1)
    private let lock = OSAllocatedUnfairLock<String?>(initialState: nil)
    /// Where the picture is drawn: the viewer screen and the floating window. Set before any track is attached.
    var layers: [AVSampleBufferDisplayLayer] = []
    /// Told the picture's size with the first frame and whenever it changes (the camera was turned).
    /// Set before any track is attached; called on the WebRTC thread.
    var onSize: (@Sendable (CGSize) -> Void)?
    private var lastSize = CGSize(width: 640, height: 480)
    private var reportedSize: CGSize?

    /// Text in place of the picture ("No signal"). It's drawn when set, without waiting for frames.
    var notice: String? {
        get { lock.withLock { $0 } }
        set {
            let before = lock.withLock { notice in
                let before = notice
                notice = newValue
                return before
            }
            guard let newValue, newValue != before,
                  let buffer = Self.noticeBuffer(newValue, background: Self.noticeBackground, size: lastSize) else { return }
            enqueue(buffer)
        }
    }

    func setSize(_ size: CGSize) {}

    func renderFrame(_ frame: RTCVideoFrame?) {
        guard let frame, notice == nil, let buffer = FrameImage.pixelBuffer(frame.buffer) else { return }
        lastSize = CGSize(width: CVPixelBufferGetWidth(buffer), height: CVPixelBufferGetHeight(buffer))
        if lastSize != reportedSize {
            reportedSize = lastSize
            onSize?(lastSize)
        }
        enqueue(buffer)
    }

    private func enqueue(_ buffer: CVPixelBuffer) {
        var format: CMVideoFormatDescription?
        CMVideoFormatDescriptionCreateForImageBuffer(allocator: nil, imageBuffer: buffer, formatDescriptionOut: &format)
        guard let format else { return }
        // One sample per layer, of the same picture.
        for layer in layers {
            var timing = CMSampleTimingInfo(duration: .invalid,
                                            presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()),
                                            decodeTimeStamp: .invalid)
            var sample: CMSampleBuffer?
            CMSampleBufferCreateReadyWithImageBuffer(allocator: nil, imageBuffer: buffer, formatDescription: format,
                                                     sampleTiming: &timing, sampleBufferOut: &sample)
            guard let sample else { continue }
            if let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: true),
               CFArrayGetCount(attachments) > 0 {
                let first = unsafeBitCast(CFArrayGetValueAtIndex(attachments, 0), to: CFMutableDictionary.self)
                CFDictionarySetValue(first, Unmanaged.passUnretained(kCMSampleAttachmentKey_DisplayImmediately).toOpaque(),
                                     Unmanaged.passUnretained(kCFBooleanTrue).toOpaque())
            }
            let renderer = layer.sampleBufferRenderer
            // A layer that isn't being shown (the screen's one in the background) fails: flush it and carry on.
            if renderer.status == .failed { renderer.flush() }
            if renderer.isReadyForMoreMediaData { renderer.enqueue(sample) }
        }
    }

    /// White text on a solid background, the size of the video.
    private static func noticeBuffer(_ text: String, background: UIColor, size: CGSize) -> CVPixelBuffer? {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let image = UIGraphicsImageRenderer(size: size, format: format).image { context in
            background.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            let style = NSMutableParagraphStyle()
            style.alignment = .center
            let attributes: [NSAttributedString.Key: Any] = [
                .font: UIFont.systemFont(ofSize: size.height / 8, weight: .bold),
                .foregroundColor: UIColor.white,
                .paragraphStyle: style,
            ]
            // It may take two lines in a narrow picture.
            let box = CGSize(width: size.width * 0.9, height: size.height)
            let height = ceil((text as NSString).boundingRect(with: box, options: .usesLineFragmentOrigin,
                                                              attributes: attributes, context: nil).height)
            (text as NSString).draw(with: CGRect(x: size.width * 0.05, y: (size.height - height) / 2,
                                                 width: box.width, height: height),
                                    options: .usesLineFragmentOrigin, attributes: attributes, context: nil)
        }
        guard let cgImage = image.cgImage else { return nil }
        var buffer: CVPixelBuffer?
        let attributes = [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary
        CVPixelBufferCreate(nil, Int(size.width), Int(size.height), kCVPixelFormatType_32BGRA, attributes, &buffer)
        guard let buffer else { return nil }
        CVPixelBufferLockBaseAddress(buffer, [])
        defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
        let context = CGContext(data: CVPixelBufferGetBaseAddress(buffer), width: Int(size.width), height: Int(size.height),
                                bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buffer),
                                space: CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
        context?.draw(cgImage, in: CGRect(origin: .zero, size: size))
        return buffer
    }
}
