import AVFoundation
import CoreImage
import os
import Photos
import WebRTC

/// A short notice above the buttons ("Photo saved to Photos"), read out by VoiceOver. It stays longer
/// while VoiceOver is running, and longer still when it comes with an "Open Settings" button.
@Observable @MainActor
final class Toast {
    private(set) var text: String?
    /// The notice is about a permission: it comes with an "Open Settings" button.
    private(set) var opensSettings = false
    private var generation = 0

    func show(_ text: String, opensSettings: Bool = false) {
        self.text = text
        self.opensSettings = opensSettings
        generation += 1
        let current = generation
        Announcer.say(text)
        Task {
            try? await Task.sleep(for: Announcer.duration(opensSettings ? 6 : 2.5))
            if self.generation == current {
                self.text = nil
                self.opensSettings = false
            }
        }
    }
}

/// Photos and videos of what comes from the camera, into this phone's Photos app.
@Observable @MainActor
final class ViewerMedia {
    /// Recording a video since then.
    private(set) var recordingSince: Date?
    /// Goes up with each photo, for the flash.
    private(set) var shots = 0
    let toast: Toast

    private static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "video")
    @ObservationIgnored private let tap = FrameTap()
    @ObservationIgnored private var track: RTCVideoTrack?
    @ObservationIgnored private var recorder: VideoRecorder?

    init(toast: Toast) {
        self.toast = toast
    }

    /// The incoming video track (or none: it was cut off, and any video being recorded is saved).
    func attach(_ track: RTCVideoTrack?) {
        guard track !== self.track else { return }
        if track == nil { stopVideo() }
        self.track?.remove(tap)
        tap.clear()
        track?.add(tap)
        self.track = track
    }

    func takePhoto() {
        guard let frame = tap.latest else { return toast.show(String(localized: "No picture has arrived yet")) }
        shots += 1
        Task {
            guard await PhotoLibrary.allowed() else { return toast.show(PhotoLibrary.deniedText, opensSettings: true) }
            let photo = await Task.detached { FrameImage.jpeg(frame) }.value
            guard let photo else { return toast.show(String(localized: "Couldn’t take the photo")) }
            do {
                try await PhotoLibrary.savePhoto(photo)
                toast.show(String(localized: "Photo saved to Photos"))
            } catch {
                Self.log.error("Photo: \(error.localizedDescription, privacy: .public)")
                toast.show(String(localized: "Couldn’t save the photo"))
            }
        }
    }

    func toggleVideo() {
        if recordingSince == nil { startVideo() } else { stopVideo() }
    }

    private func startVideo() {
        Task {
            guard await PhotoLibrary.allowed() else { return toast.show(PhotoLibrary.deniedText, opensSettings: true) }
            guard recordingSince == nil, track != nil else { return }
            let url = FileManager.default.temporaryDirectory.appendingPathComponent("baby-\(UUID().uuidString).mp4")
            let recorder = VideoRecorder(url: url)
            self.recorder = recorder
            tap.onFrame = { frame in recorder.append(frame) }
            ViewerAudioDevice.shared.setSink { samples, count, hostTime in
                recorder.append(samples, count: count, hostTime: hostTime)
            }
            recordingSince = Date()
            Self.log.info("Recording video")
        }
    }

    /// Stops and saves the recording (if there is one).
    func stopVideo() {
        guard let recorder else { return }
        self.recorder = nil
        recordingSince = nil
        tap.onFrame = nil
        ViewerAudioDevice.shared.setSink(nil)
        Task {
            guard let url = await recorder.finish() else { return toast.show(String(localized: "Couldn’t record the video")) }
            do {
                try await PhotoLibrary.saveVideo(url)
                toast.show(String(localized: "Video saved to Photos"))
            } catch {
                Self.log.error("Video: \(error.localizedDescription, privacy: .public)")
                toast.show(String(localized: "Couldn’t save the video"))
            }
            try? FileManager.default.removeItem(at: url)
        }
    }
}

/// Hooks onto the video track like one more screen: keeps the latest frame and, while recording,
/// passes each one on. Called on the WebRTC thread.
final class FrameTap: NSObject, RTCVideoRenderer, @unchecked Sendable {
    private let lock = NSLock()
    private var last: RTCVideoFrame?
    private var forward: ((RTCVideoFrame) -> Void)?

    var latest: RTCVideoFrame? { lock.withLock { last } }

    var onFrame: ((RTCVideoFrame) -> Void)? {
        get { lock.withLock { forward } }
        set { lock.withLock { forward = newValue } }
    }

    func clear() {
        lock.withLock { last = nil }
    }

    func setSize(_ size: CGSize) {}

    func renderFrame(_ frame: RTCVideoFrame?) {
        guard let frame else { return }
        let forward = lock.withLock { () -> ((RTCVideoFrame) -> Void)? in
            last = frame
            return self.forward
        }
        forward?(frame)
    }
}

/// A WebRTC frame as an image.
enum FrameImage {
    private static let context = CIContext()

    /// As JPEG, rotated as it's seen. With `maxSide`, scaled down so its longer side doesn't exceed it.
    static func jpeg(_ frame: RTCVideoFrame, maxSide: CGFloat? = nil, quality: CGFloat = 0.92) -> Data? {
        guard let buffer = pixelBuffer(frame.buffer) else { return nil }
        var image = CIImage(cvPixelBuffer: buffer).oriented(orientation(frame.rotation))
        if let maxSide {
            let scale = min(1, maxSide / max(image.extent.width, image.extent.height))
            image = image.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
        }
        guard let space = CGColorSpace(name: CGColorSpace.sRGB) else { return nil }
        return context.jpegRepresentation(of: image, colorSpace: space,
                                          options: [kCGImageDestinationLossyCompressionQuality as CIImageRepresentationOption: quality])
    }

    static func orientation(_ rotation: RTCVideoRotation) -> CGImagePropertyOrientation {
        switch rotation {
        case ._90: .right
        case ._180: .down
        case ._270: .left
        default: .up
        }
    }

    /// Hardware-decoded video already arrives as a CVPixelBuffer; the rest (VP8) as I420, which is copied to NV12.
    static func pixelBuffer(_ buffer: RTCVideoFrameBuffer) -> CVPixelBuffer? {
        if let native = buffer as? RTCCVPixelBuffer { return native.pixelBuffer }
        let i420 = buffer.toI420()
        let width = Int(i420.width), height = Int(i420.height)
        var out: CVPixelBuffer?
        let attributes = [kCVPixelBufferIOSurfacePropertiesKey: [:]] as CFDictionary
        guard CVPixelBufferCreate(nil, width, height, kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange, attributes, &out) == kCVReturnSuccess,
              let out
        else { return nil }
        CVPixelBufferLockBaseAddress(out, [])
        defer { CVPixelBufferUnlockBaseAddress(out, []) }
        guard let luma = CVPixelBufferGetBaseAddressOfPlane(out, 0)?.assumingMemoryBound(to: UInt8.self),
              let chroma = CVPixelBufferGetBaseAddressOfPlane(out, 1)?.assumingMemoryBound(to: UInt8.self)
        else { return nil }
        let lumaStride = CVPixelBufferGetBytesPerRowOfPlane(out, 0)
        let chromaStride = CVPixelBufferGetBytesPerRowOfPlane(out, 1)
        for row in 0..<height {
            (luma + row * lumaStride).update(from: i420.dataY + row * Int(i420.strideY), count: width)
        }
        for row in 0..<(height + 1) / 2 {
            let line = chroma + row * chromaStride
            let u = i420.dataU + row * Int(i420.strideU)
            let v = i420.dataV + row * Int(i420.strideV)
            for column in 0..<(width + 1) / 2 {
                line[2 * column] = u[column]
                line[2 * column + 1] = v[column]
            }
        }
        return out
    }
}

/// Records the incoming frames and sound into an MP4 (H.264 + AAC). Everything goes through its queue.
/// Times come from the system clock: each frame's arrival time and each chunk of sound's playback
/// time. It starts with the first frame.
final class VideoRecorder: @unchecked Sendable {
    private let url: URL
    private let queue = DispatchQueue(label: "com.dobratechlabs.babymonitor.recording")
    private var writer: AVAssetWriter?
    private var video: AVAssetWriterInputPixelBufferAdaptor?
    private var audio: AVAssetWriterInput?
    private var audioFormat: CMAudioFormatDescription?
    private var start: CMTime?
    /// The time of the last frame written (each one has to come after the previous one).
    /// Starts at -∞: an invalid CMTime compares as greater than any other.
    private var lastVideo: CMTime = .negativeInfinity
    private var finished = false
    private static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "video")

    init(url: URL) {
        self.url = url
    }

    func append(_ frame: RTCVideoFrame) {
        let time = CMClockGetTime(CMClockGetHostTimeClock())
        guard let buffer = FrameImage.pixelBuffer(frame.buffer) else { return }
        queue.async { [self] in
            guard !finished else { return }
            if writer == nil { begin(buffer, rotation: frame.rotation, at: time) }
            guard let video, video.assetWriterInput.isReadyForMoreMediaData, time > lastVideo else { return }
            if video.append(buffer, withPresentationTime: time) { lastVideo = time }
        }
    }

    func append(_ samples: UnsafePointer<Int16>, count: Int, hostTime: UInt64) {
        let copy = Data(bytes: samples, count: count * 2)
        let time = CMClockMakeHostTimeFromSystemUnits(hostTime)
        queue.async { [self] in
            guard !finished, let start, time >= start, let audio, audio.isReadyForMoreMediaData,
                  let sample = sampleBuffer(copy, frames: count, at: time)
            else { return }
            audio.append(sample)
        }
    }

    /// Closes the file. With no frames at all, there's no video.
    func finish() async -> URL? {
        await withCheckedContinuation { continuation in
            queue.async { [self] in
                finished = true
                guard let writer, writer.status == .writing else { return continuation.resume(returning: nil) }
                video?.assetWriterInput.markAsFinished()
                audio?.markAsFinished()
                writer.finishWriting {
                    if writer.status != .completed {
                        Self.log.error("Video not finished: \(writer.error?.localizedDescription ?? "?", privacy: .public)")
                    }
                    continuation.resume(returning: writer.status == .completed ? self.url : nil)
                }
            }
        }
    }

    private func begin(_ buffer: CVPixelBuffer, rotation: RTCVideoRotation, at time: CMTime) {
        guard let writer = try? AVAssetWriter(outputURL: url, fileType: .mp4) else { return }
        let width = CVPixelBufferGetWidth(buffer), height = CVPixelBufferGetHeight(buffer)
        let videoInput = AVAssetWriterInput(mediaType: .video, outputSettings: [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: width,
            AVVideoHeightKey: height,
            AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 8_000_000],
        ])
        videoInput.expectsMediaDataInRealTime = true
        videoInput.transform = Self.transform(rotation)
        let audioInput = AVAssetWriterInput(mediaType: .audio, outputSettings: [
            AVFormatIDKey: kAudioFormatMPEG4AAC,
            AVSampleRateKey: ViewerAudioDevice.rate,
            AVNumberOfChannelsKey: 1,
            AVEncoderBitRateKey: 96_000,
        ])
        audioInput.expectsMediaDataInRealTime = true
        guard writer.canAdd(videoInput), writer.canAdd(audioInput) else { return }
        writer.add(videoInput)
        writer.add(audioInput)
        // The adaptor has to exist before writing starts (otherwise AVFoundation aborts).
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: videoInput, sourcePixelBufferAttributes: nil)
        guard writer.startWriting() else {
            Self.log.error("Video won't start: \(writer.error?.localizedDescription ?? "?", privacy: .public)")
            return
        }
        writer.startSession(atSourceTime: time)
        self.writer = writer
        video = adaptor
        audio = audioInput
        start = time
    }

    private static func transform(_ rotation: RTCVideoRotation) -> CGAffineTransform {
        switch rotation {
        case ._90: CGAffineTransform(rotationAngle: .pi / 2)
        case ._180: CGAffineTransform(rotationAngle: .pi)
        case ._270: CGAffineTransform(rotationAngle: -.pi / 2)
        default: .identity
        }
    }

    /// 16-bit, mono, 48 kHz.
    private func sampleBuffer(_ data: Data, frames: Int, at time: CMTime) -> CMSampleBuffer? {
        if audioFormat == nil {
            var description = AudioStreamBasicDescription(
                mSampleRate: ViewerAudioDevice.rate, mFormatID: kAudioFormatLinearPCM,
                mFormatFlags: kLinearPCMFormatFlagIsSignedInteger | kLinearPCMFormatFlagIsPacked,
                mBytesPerPacket: 2, mFramesPerPacket: 1, mBytesPerFrame: 2, mChannelsPerFrame: 1,
                mBitsPerChannel: 16, mReserved: 0
            )
            CMAudioFormatDescriptionCreate(allocator: nil, asbd: &description, layoutSize: 0, layout: nil,
                                           magicCookieSize: 0, magicCookie: nil, extensions: nil,
                                           formatDescriptionOut: &audioFormat)
        }
        guard let audioFormat else { return nil }
        var block: CMBlockBuffer?
        guard CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: data.count,
                                                 blockAllocator: nil, customBlockSource: nil, offsetToData: 0,
                                                 dataLength: data.count, flags: kCMBlockBufferAssureMemoryNowFlag,
                                                 blockBufferOut: &block) == noErr,
              let block
        else { return nil }
        let copied = data.withUnsafeBytes { bytes in
            CMBlockBufferReplaceDataBytes(with: bytes.baseAddress!, blockBuffer: block, offsetIntoDestination: 0, dataLength: data.count)
        }
        guard copied == noErr else { return nil }
        var sample: CMSampleBuffer?
        CMAudioSampleBufferCreateReadyWithPacketDescriptions(allocator: nil, dataBuffer: block, formatDescription: audioFormat,
                                                             sampleCount: frames, presentationTimeStamp: time,
                                                             packetDescriptions: nil, sampleBufferOut: &sample)
        return sample
    }
}

/// The Photos app: add-only (it can't see what's already there).
enum PhotoLibrary {
    static var deniedText: String { String(localized: "Photos access is off. Turn it on in Settings to save photos and videos.") }

    static func allowed() async -> Bool {
        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        return status == .authorized || status == .limited
    }

    static func savePhoto(_ data: Data) async throws {
        try await PHPhotoLibrary.shared().performChanges {
            PHAssetCreationRequest.forAsset().addResource(with: .photo, data: data, options: nil)
        }
    }

    static func saveVideo(_ url: URL) async throws {
        try await PHPhotoLibrary.shared().performChanges {
            PHAssetCreationRequest.forAsset().addResource(with: .video, fileURL: url, options: nil)
        }
    }
}
