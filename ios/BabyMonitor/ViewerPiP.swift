import AVKit
import os
import UIKit
import WebRTC

/// The camera's picture: on the viewer screen and, when leaving the app, in a floating window
/// (Picture in Picture) like a Safari video, with its X to close it and its pause button.
/// Both are the same AVSampleBufferDisplayLayer, which iOS keeps drawing with the app in the
/// background. The camera sends the picture already rotated (`PeerLink.withoutRotationFlag`): the
/// layer doesn't rotate.
@MainActor
final class ViewerPiP: NSObject, AVPictureInPictureControllerDelegate, AVPictureInPictureSampleBufferPlaybackDelegate {
    private static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "video")

    /// The view that draws the video; the viewer screen puts it where it belongs.
    let view = SampleView()
    private let feeder = SampleFeeder()
    private var controller: AVPictureInPictureController?
    private var track: RTCVideoTrack?

    override init() {
        super.init()
        feeder.layer = view.sampleLayer
        guard AVPictureInPictureController.isPictureInPictureSupported() else { return }
        let source = AVPictureInPictureController.ContentSource(sampleBufferDisplayLayer: view.sampleLayer,
                                                                playbackDelegate: self)
        let controller = AVPictureInPictureController(contentSource: source)
        controller.canStartPictureInPictureAutomaticallyFromInline = true
        controller.requiresLinearPlayback = true  // live: no skipping forward or back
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

    /// "No signal" (or nothing) in place of the picture in the floating window.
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
        feeder.paused = false
    }

    // MARK: AVPictureInPictureSampleBufferPlaybackDelegate

    nonisolated func pictureInPictureController(_ controller: AVPictureInPictureController, setPlaying playing: Bool) {
        feeder.paused = !playing
        DispatchQueue.main.async { controller.invalidatePlaybackState() }
    }

    nonisolated func pictureInPictureControllerTimeRangeForPlayback(_ controller: AVPictureInPictureController) -> CMTimeRange {
        // Live: no beginning and no end.
        CMTimeRange(start: .negativeInfinity, duration: .positiveInfinity)
    }

    nonisolated func pictureInPictureControllerIsPlaybackPaused(_ controller: AVPictureInPictureController) -> Bool {
        feeder.paused
    }

    nonisolated func pictureInPictureController(_ controller: AVPictureInPictureController,
                                                didTransitionToRenderSize newRenderSize: CMVideoDimensions) {}

    nonisolated func pictureInPictureController(_ controller: AVPictureInPictureController,
                                                skipByInterval skipInterval: CMTime,
                                                completion completionHandler: @escaping () -> Void) {
        completionHandler()
    }

    // MARK: AVPictureInPictureControllerDelegate

    nonisolated func pictureInPictureController(_ controller: AVPictureInPictureController,
                                                failedToStartPictureInPictureWithError error: Error) {
        Self.log.error("PiP: \(error.localizedDescription, privacy: .public)")
    }

    nonisolated func pictureInPictureControllerDidStartPictureInPicture(_ controller: AVPictureInPictureController) {
        Self.log.info("PiP started")
    }

    nonisolated func pictureInPictureControllerDidStopPictureInPicture(_ controller: AVPictureInPictureController) {
        // Closed with the X while paused: on return, the picture is live again.
        feeder.paused = false
    }
}

/// A view whose layer is an AVSampleBufferDisplayLayer that fills the view.
final class SampleView: UIView {
    override class var layerClass: AnyClass { AVSampleBufferDisplayLayer.self }
    var sampleLayer: AVSampleBufferDisplayLayer { layer as! AVSampleBufferDisplayLayer }

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .black
        sampleLayer.videoGravity = .resizeAspectFill  // full screen, no bars
        clipsToBounds = true
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }
}

/// Passes each WebRTC frame to the layer to show it right away. Called on the WebRTC thread.
/// With a notice it passes the notice instead; while paused, a "Paused" frame (the notice comes first).
final class SampleFeeder: NSObject, RTCVideoRenderer, @unchecked Sendable {
    private typealias State = (paused: Bool, notice: String?)
    private static let pausedText = String(localized: "Paused · sound continues",
                                           comment: "Picture in Picture while paused: the baby's sound keeps playing")
    private let lock = OSAllocatedUnfairLock<State>(initialState: (false, nil))
    var layer: AVSampleBufferDisplayLayer?
    private var lastSize = CGSize(width: 640, height: 480)

    /// Paused from the floating window: the sound keeps going, the picture says so.
    var paused: Bool {
        get { lock.withLock { $0.paused } }
        set { change { $0.paused = newValue } }
    }

    /// Text in place of the picture ("No signal"). It's drawn when set, without waiting for frames.
    var notice: String? {
        get { lock.withLock { $0.notice } }
        set { change { $0.notice = newValue } }
    }

    /// Applies a change and, if what's drawn in place of the picture changes, draws it right away.
    private func change(_ apply: (inout State) -> Void) {
        let (before, after) = lock.withLock { state in
            let before = state
            apply(&state)
            return (before, state)
        }
        guard let card = Self.card(after), Self.card(before)?.text != card.text,
              let buffer = Self.noticeBuffer(card.text, background: card.background, size: lastSize) else { return }
        enqueue(buffer)
    }

    /// What's drawn instead of the picture, if anything: "No signal" first, then "Paused".
    private static func card(_ state: State) -> (text: String, background: UIColor)? {
        if let notice = state.notice {
            return (notice, UIColor(red: 0xd9 / 255, green: 0x3a / 255, blue: 0x40 / 255, alpha: 1))
        }
        if state.paused {
            return (pausedText, UIColor(red: 0x1c / 255, green: 0x17 / 255, blue: 0x24 / 255, alpha: 1))
        }
        return nil
    }

    func setSize(_ size: CGSize) {}

    func renderFrame(_ frame: RTCVideoFrame?) {
        let state = lock.withLock { $0 }
        guard let frame, !state.paused, state.notice == nil,
              let buffer = FrameImage.pixelBuffer(frame.buffer) else { return }
        lastSize = CGSize(width: CVPixelBufferGetWidth(buffer), height: CVPixelBufferGetHeight(buffer))
        enqueue(buffer)
    }

    private func enqueue(_ buffer: CVPixelBuffer) {
        guard let layer else { return }
        var format: CMVideoFormatDescription?
        CMVideoFormatDescriptionCreateForImageBuffer(allocator: nil, imageBuffer: buffer, formatDescriptionOut: &format)
        guard let format else { return }
        var timing = CMSampleTimingInfo(duration: .invalid,
                                        presentationTimeStamp: CMClockGetTime(CMClockGetHostTimeClock()),
                                        decodeTimeStamp: .invalid)
        var sample: CMSampleBuffer?
        CMSampleBufferCreateReadyWithImageBuffer(allocator: nil, imageBuffer: buffer, formatDescription: format,
                                                 sampleTiming: &timing, sampleBufferOut: &sample)
        guard let sample else { return }
        if let attachments = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: true),
           CFArrayGetCount(attachments) > 0 {
            let first = unsafeBitCast(CFArrayGetValueAtIndex(attachments, 0), to: CFMutableDictionary.self)
            CFDictionarySetValue(first, Unmanaged.passUnretained(kCMSampleAttachmentKey_DisplayImmediately).toOpaque(),
                                 Unmanaged.passUnretained(kCFBooleanTrue).toOpaque())
        }
        let renderer = layer.sampleBufferRenderer
        // After going to the background without the floating window the layer fails: flush it and carry on.
        if renderer.status == .failed { renderer.flush() }
        if renderer.isReadyForMoreMediaData { renderer.enqueue(sample) }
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
            // It may take two lines ("Paused · sound continues" in a narrow picture).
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
