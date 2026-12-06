import AVKit
import os
import UIKit
import WebRTC

/// La imagen de la cámara: en la pantalla del espectador y, al salir de la app, en una ventana
/// flotante (Picture in Picture) como la de un vídeo de Safari, con su X para cerrarla y su pausa.
/// Las dos son el mismo AVSampleBufferDisplayLayer, que iOS sigue pintando con la app en segundo
/// plano. La cámara manda la imagen ya girada (`PeerLink.withoutRotationFlag`): la capa no gira.
@MainActor
final class ViewerPiP: NSObject, AVPictureInPictureControllerDelegate, AVPictureInPictureSampleBufferPlaybackDelegate {
    private static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "video")

    /// La vista que pinta el vídeo; la pantalla del espectador la coloca donde toca.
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
        controller.requiresLinearPlayback = true  // en directo: sin avanzar ni retroceder
        controller.delegate = self
        self.controller = controller
    }

    /// La pista de vídeo que llega (o ninguna): la imagen se queda con el último fotograma.
    func attach(_ track: RTCVideoTrack?) {
        guard track !== self.track else { return }
        self.track?.remove(feeder)
        track?.add(feeder)
        self.track = track
    }

    /// "Sin señal" (o nada) en lugar de la imagen de la ventana flotante.
    func setNotice(_ text: String?) {
        feeder.notice = text
    }

    /// Se vuelve a la app por otro camino (la Live Activity, el icono): la ventana flotante sobra.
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
        // En directo: sin principio ni fin.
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
        Self.log.info("PiP abierto")
    }

    nonisolated func pictureInPictureControllerDidStopPictureInPicture(_ controller: AVPictureInPictureController) {
        // Cerrada con la X en pausa: al volver, la imagen sigue en directo.
        feeder.paused = false
    }
}

/// Una vista cuya capa es un AVSampleBufferDisplayLayer que llena la vista.
final class SampleView: UIView {
    override class var layerClass: AnyClass { AVSampleBufferDisplayLayer.self }
    var sampleLayer: AVSampleBufferDisplayLayer { layer as! AVSampleBufferDisplayLayer }

    override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .black
        sampleLayer.videoGravity = .resizeAspectFill  // toda la pantalla, sin franjas
        clipsToBounds = true
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }
}

/// Pasa cada fotograma de WebRTC a la capa, para mostrarlo al momento. Llega en el hilo de WebRTC.
/// En pausa no pasa ninguno; con aviso pasa el aviso en su lugar.
final class SampleFeeder: NSObject, RTCVideoRenderer, @unchecked Sendable {
    private let lock = OSAllocatedUnfairLock<(paused: Bool, notice: String?)>(initialState: (false, nil))
    var layer: AVSampleBufferDisplayLayer?
    private var lastSize = CGSize(width: 640, height: 480)

    var paused: Bool {
        get { lock.withLock { $0.paused } }
        set { lock.withLock { $0.paused = newValue } }
    }

    /// Un texto en lugar de la imagen ("Sin señal"). Se pinta al ponerlo, sin esperar fotogramas.
    var notice: String? {
        get { lock.withLock { $0.notice } }
        set {
            let changed = lock.withLock { state in
                defer { state.notice = newValue }
                return state.notice != newValue
            }
            guard changed, let newValue, let buffer = Self.noticeBuffer(newValue, size: lastSize) else { return }
            enqueue(buffer)
        }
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
        // Tras ir a segundo plano sin ventana flotante la capa falla: se limpia y sigue.
        if renderer.status == .failed { renderer.flush() }
        if renderer.isReadyForMoreMediaData { renderer.enqueue(sample) }
    }

    /// Fondo rojo con el texto en blanco, del tamaño del vídeo.
    private static func noticeBuffer(_ text: String, size: CGSize) -> CVPixelBuffer? {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let image = UIGraphicsImageRenderer(size: size, format: format).image { context in
            UIColor(red: 0xd9 / 255, green: 0x3a / 255, blue: 0x40 / 255, alpha: 1).setFill()
            context.fill(CGRect(origin: .zero, size: size))
            let style = NSMutableParagraphStyle()
            style.alignment = .center
            let attributes: [NSAttributedString.Key: Any] = [
                .font: UIFont.systemFont(ofSize: size.height / 8, weight: .bold),
                .foregroundColor: UIColor.white,
                .paragraphStyle: style,
            ]
            let height = (text as NSString).size(withAttributes: attributes).height
            (text as NSString).draw(in: CGRect(x: 0, y: (size.height - height) / 2, width: size.width, height: height),
                                    withAttributes: attributes)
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
