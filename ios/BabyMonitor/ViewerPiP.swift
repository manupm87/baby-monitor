import AVKit
import os
import UIKit
import WebRTC

/// La imagen de la cámara en una ventana flotante (Picture in Picture) al salir del espectador.
/// Es la de las videollamadas: sin botones de reproducir ni avanzar, y se abre sola al ir a
/// segundo plano. Los fotogramas van a un AVSampleBufferDisplayLayer, que iOS sigue pintando con
/// la app en segundo plano (la vista Metal de WebRTC no puede).
@MainActor
final class ViewerPiP: NSObject, AVPictureInPictureControllerDelegate {
    private static let log = Logger(subsystem: "com.manupm87.babymonitor", category: "video")

    private let content = AVPictureInPictureVideoCallViewController()
    private let display = RotatedSampleView()
    private let feeder = SampleFeeder()
    private let notice = UILabel()
    private var controller: AVPictureInPictureController?
    private weak var source: UIView?
    private var track: RTCVideoTrack?

    override init() {
        super.init()
        content.view.backgroundColor = .black
        display.frame = content.view.bounds
        display.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        content.view.addSubview(display)

        notice.font = .preferredFont(forTextStyle: .headline)
        notice.textColor = .white
        notice.textAlignment = .center
        notice.numberOfLines = 0
        notice.backgroundColor = UIColor(red: 0xd9 / 255, green: 0x3a / 255, blue: 0x40 / 255, alpha: 0.85)
        notice.frame = content.view.bounds
        notice.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        notice.isHidden = true
        content.view.addSubview(notice)

        feeder.layer = display.sampleLayer
        feeder.onShape = { [weak self] size, rotation in
            DispatchQueue.main.async { self?.reshape(size, rotation) }
        }
    }

    /// La pista de vídeo que llega (o ninguna): la ventana se queda con el último fotograma.
    func attach(_ track: RTCVideoTrack?) {
        guard track !== self.track else { return }
        self.track?.remove(feeder)
        track?.add(feeder)
        self.track = track
    }

    /// La vista del vídeo en la app: de ella sale la ventana flotante y a ella vuelve.
    func setSource(_ view: UIView) {
        guard view !== source, AVPictureInPictureController.isPictureInPictureSupported() else { return }
        source = view
        controller?.stopPictureInPicture()
        let contentSource = AVPictureInPictureController.ContentSource(activeVideoCallSourceView: view, contentViewController: content)
        let controller = AVPictureInPictureController(contentSource: contentSource)
        controller.canStartPictureInPictureAutomaticallyFromInline = true
        controller.delegate = self
        self.controller = controller
    }

    /// "Sin señal" (o nada) sobre la imagen de la ventana flotante.
    func setNotice(_ text: String?) {
        notice.text = text
        notice.isHidden = text == nil
    }

    /// Se vuelve a la app por otro camino (la Live Activity, el icono): la ventana flotante sobra.
    func appBecameActive() {
        guard let controller, controller.isPictureInPictureActive else { return }
        controller.stopPictureInPicture()
    }

    func stop() {
        controller?.stopPictureInPicture()
        controller = nil
        source = nil
        attach(nil)
    }

    private func reshape(_ size: CGSize, _ rotation: RTCVideoRotation) {
        display.rotation = rotation
        let turned = rotation == ._90 || rotation == ._270
        content.preferredContentSize = turned ? CGSize(width: size.height, height: size.width) : size
    }

    nonisolated func pictureInPictureController(_ controller: AVPictureInPictureController,
                                                failedToStartPictureInPictureWithError error: Error) {
        Self.log.error("PiP: \(error.localizedDescription, privacy: .public)")
    }

    nonisolated func pictureInPictureControllerDidStartPictureInPicture(_ controller: AVPictureInPictureController) {
        Self.log.info("PiP abierto")
    }
}

/// Un AVSampleBufferDisplayLayer girado como llega el vídeo (la cámara suele mandarlo tumbado).
final class RotatedSampleView: UIView {
    let sampleLayer = AVSampleBufferDisplayLayer()
    var rotation: RTCVideoRotation = ._0 {
        didSet { setNeedsLayout() }
    }

    override init(frame: CGRect) {
        super.init(frame: frame)
        sampleLayer.videoGravity = .resizeAspectFill
        layer.addSublayer(sampleLayer)
        clipsToBounds = true
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func layoutSubviews() {
        super.layoutSubviews()
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        let turned = rotation == ._90 || rotation == ._270
        sampleLayer.bounds = CGRect(x: 0, y: 0,
                                    width: turned ? bounds.height : bounds.width,
                                    height: turned ? bounds.width : bounds.height)
        sampleLayer.position = CGPoint(x: bounds.midX, y: bounds.midY)
        let angle: CGFloat = switch rotation {
        case ._90: .pi / 2
        case ._180: .pi
        case ._270: -.pi / 2
        default: 0
        }
        sampleLayer.setAffineTransform(CGAffineTransform(rotationAngle: angle))
        CATransaction.commit()
    }
}

/// Pasa cada fotograma de WebRTC a la capa, para mostrarlo al momento. Llega en el hilo de WebRTC.
final class SampleFeeder: NSObject, RTCVideoRenderer, @unchecked Sendable {
    var layer: AVSampleBufferDisplayLayer?
    /// Cambia el tamaño o el giro del vídeo.
    var onShape: ((CGSize, RTCVideoRotation) -> Void)?
    private var shape: (CGSize, RTCVideoRotation)?

    func setSize(_ size: CGSize) {}

    func renderFrame(_ frame: RTCVideoFrame?) {
        guard let frame, let layer, let buffer = FrameImage.pixelBuffer(frame.buffer) else { return }
        let size = CGSize(width: CVPixelBufferGetWidth(buffer), height: CVPixelBufferGetHeight(buffer))
        if shape?.0 != size || shape?.1 != frame.rotation {
            shape = (size, frame.rotation)
            onShape?(size, frame.rotation)
        }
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
}
