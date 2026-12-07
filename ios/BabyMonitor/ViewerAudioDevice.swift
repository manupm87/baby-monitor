import AVFoundation
import os
import WebRTC

/// The viewer's audio session: record and play, through the speaker. The microphone only opens while
/// "Talk" is held down (the iOS orange dot only shows then).
enum ViewerAudioSession {
    static func activate() throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothA2DP])
        // With a recording session, iOS silences haptics (and "Talk" vibrates on press and release).
        try session.setAllowHapticsAndSystemSoundsDuringRecording(true)
        try session.setPreferredSampleRate(ViewerAudioDevice.rate)
        try session.setActive(true)
    }
}

/// The viewer's audio, with AVAudioEngine.
///
/// WebRTC's default audio is the one for calls (VoiceProcessingIO): it opens the microphone and echo
/// cancellation from the start, and starting it blocked WebRTC's network thread for several seconds
/// (with no video) until iOS killed the app. Here:
/// - It plays what comes from the camera (and hands it to whoever is recording a video).
/// - Only while talking, it opens the microphone with another engine and delivers the voice to
///   WebRTC. The baby's sound is muted then (and for half a second after) so it doesn't feed back:
///   like a walkie-talkie.
///
/// WebRTC calls these methods from its own thread; the render block, from the audio thread.
final class ViewerAudioDevice: NSObject, RTCAudioDevice {
    static let shared = ViewerAudioDevice()

    /// What's being played, for recording: 16-bit samples, how many, and their time (host time).
    typealias Sink = @Sendable (UnsafePointer<Int16>, Int, UInt64) -> Void

    private static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "audio")
    static let rate = 48_000.0
    /// Frames requested from WebRTC at once (the render block splits them up if it needs more).
    private static let chunk = 1024
    /// After releasing "Talk", the baby's sound stays muted for this long: what's still playing of
    /// your voice on the camera comes back through its microphone.
    private static let echoTail = 0.6

    private let lock = NSLock()
    private var delegate: RTCAudioDeviceDelegate?
    private var engine: AVAudioEngine?
    private var micEngine: AVAudioEngine?
    private var observers: [NSObjectProtocol] = []
    private var playoutInitialized = false
    private var playing = false
    private var recordingInitialized = false
    private var recording = false
    /// Until when (host time) the baby's sound is muted.
    private let mutedUntil = OSAllocatedUnfairLock<UInt64>(initialState: 0)
    private let sink = OSAllocatedUnfairLock<Sink?>(initialState: nil)
    /// How loud the camera's sound is, for the meter and the sound alerts.
    let meter = LevelMeter()
    /// 16-bit samples from WebRTC, before converting them to floating point.
    private let scratch = UnsafeMutablePointer<Int16>.allocate(capacity: chunk)

    deinit {
        scratch.deallocate()
    }

    /// From now on the recorder receives what's playing (without the silence while talking).
    func setSink(_ sink: Sink?) {
        self.sink.withLock { $0 = sink }
    }

    // MARK: Format (WebRTC gives and takes 16-bit, interleaved)

    var deviceInputSampleRate: Double { Self.rate }
    var inputIOBufferDuration: TimeInterval { 0.01 }
    var inputNumberOfChannels: Int { 1 }
    var inputLatency: TimeInterval { 0 }
    var deviceOutputSampleRate: Double { Self.rate }
    var outputIOBufferDuration: TimeInterval { AVAudioSession.sharedInstance().ioBufferDuration }
    var outputNumberOfChannels: Int { 1 }
    var outputLatency: TimeInterval { AVAudioSession.sharedInstance().outputLatency }

    // MARK: Lifecycle

    var isInitialized: Bool { lock.withLock { delegate != nil } }

    func initialize(with delegate: RTCAudioDeviceDelegate) -> Bool {
        lock.withLock { self.delegate = delegate }
        return true
    }

    func terminateDevice() -> Bool {
        _ = stopPlayout()
        _ = stopRecording()
        lock.withLock {
            delegate = nil
            playoutInitialized = false
            recordingInitialized = false
        }
        return true
    }

    var isPlayoutInitialized: Bool { lock.withLock { playoutInitialized } }
    var isPlaying: Bool { lock.withLock { playing } }

    func initializePlayout() -> Bool {
        lock.withLock { playoutInitialized = true }
        return true
    }

    func startPlayout() -> Bool {
        guard let getPlayoutData = lock.withLock({ delegate?.getPlayoutData }) else { return false }
        do {
            try ViewerAudioSession.activate()
        } catch {
            Self.log.error("Can't activate the audio session: \(error.localizedDescription, privacy: .public)")
            return false
        }

        let engine = AVAudioEngine()
        guard let format = AVAudioFormat(standardFormatWithSampleRate: Self.rate, channels: 1) else { return false }
        let scratch = scratch
        let mutedUntil = mutedUntil
        let sink = sink
        let meter = meter
        let ticksPerSecond = AVAudioTime.hostTime(forSeconds: 1)
        let source = AVAudioSourceNode(format: format) { _, timestamp, frameCount, buffers in
            let out = UnsafeMutableAudioBufferListPointer(buffers)
            guard let samples = out.first?.mData?.assumingMemoryBound(to: Float.self) else { return noErr }
            let muted = mach_absolute_time() < mutedUntil.withLock { $0 }
            let record = sink.withLock { $0 }
            var done = 0
            let total = Int(frameCount)
            while done < total {
                let frames = min(Self.chunk, total - done)
                var flags = AudioUnitRenderActionFlags()
                var list = AudioBufferList(
                    mNumberBuffers: 1,
                    mBuffers: AudioBuffer(mNumberChannels: 1, mDataByteSize: UInt32(frames * 2), mData: scratch)
                )
                let status = getPlayoutData(&flags, timestamp, 0, UInt32(frames), &list)
                if status != noErr { scratch.update(repeating: 0, count: frames) }
                if let record {
                    let offset = UInt64(Double(done) / Self.rate * Double(ticksPerSecond))
                    record(scratch, frames, timestamp.pointee.mHostTime + offset)
                }
                for i in 0..<frames {
                    samples[done + i] = muted ? 0 : Float(scratch[i]) / 32768
                }
                meter.measure(scratch, count: frames, muted: muted)
                done += frames
            }
            return noErr
        }
        engine.attach(source)
        engine.connect(source, to: engine.mainMixerNode, format: format)
        engine.prepare()
        do {
            try engine.start()
        } catch {
            Self.log.error("Audio won't start: \(error.localizedDescription, privacy: .public)")
            return false
        }
        lock.withLock {
            self.engine = engine
            playing = true
        }
        watch(engine)
        Self.log.info("Playing")
        return true
    }

    func stopPlayout() -> Bool {
        let engine = lock.withLock { () -> AVAudioEngine? in
            let engine = self.engine
            self.engine = nil
            playing = false
            return engine
        }
        observers.forEach(NotificationCenter.default.removeObserver)
        observers = []
        engine?.stop()
        return true
    }

    /// A call, or switching from headphones to the speaker, stops the engine: it's restarted.
    private func watch(_ engine: AVAudioEngine) {
        let center = NotificationCenter.default
        let restart: (Notification) -> Void = { [weak self, weak engine] _ in
            guard let self, let engine, lock.withLock({ self.engine === engine }), !engine.isRunning else { return }
            try? AVAudioSession.sharedInstance().setActive(true)
            do {
                try engine.start()
            } catch {
                Self.log.error("Audio didn't come back: \(error.localizedDescription, privacy: .public)")
            }
        }
        observers = [
            center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main, using: restart),
            center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { note in
                let type = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt).flatMap(AVAudioSession.InterruptionType.init)
                if type == .ended { restart(note) }
            },
        ]
    }

    // MARK: Talking

    /// WebRTC "records" as soon as there's a voice track, but the microphone doesn't open until `startTalking`.
    var isRecordingInitialized: Bool { lock.withLock { recordingInitialized } }
    var isRecording: Bool { lock.withLock { recording } }

    func initializeRecording() -> Bool {
        lock.withLock { recordingInitialized = true }
        return true
    }

    func startRecording() -> Bool {
        lock.withLock { recording = true }
        return true
    }

    func stopRecording() -> Bool {
        lock.withLock { recording = false }
        return true
    }

    /// Opens the microphone and mutes the baby's sound. From the main thread, with microphone permission.
    func startTalking() -> Bool {
        guard micEngine == nil else { return true }
        guard let delegate = lock.withLock({ recording ? delegate : nil }) else {
            Self.log.error("Talk: WebRTC has no voice track")
            return false
        }
        mutedUntil.withLock { $0 = .max }
        let deliver = delegate.deliverRecordedData
        // The microphone delivers from a different thread than last time: WebRTC needs to know.
        delegate.dispatchAsync { delegate.notifyAudioInputInterrupted() }

        let engine = AVAudioEngine()
        let input = engine.inputNode
        let inputFormat = input.outputFormat(forBus: 0)
        guard inputFormat.sampleRate > 0, inputFormat.channelCount > 0,
              let voiceFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: Self.rate, channels: 1, interleaved: true),
              let converter = AVAudioConverter(from: inputFormat, to: voiceFormat)
        else {
            Self.log.error("Talk: the microphone has no format")
            stopTalking()
            return false
        }
        input.installTap(onBus: 0, bufferSize: 1024, format: inputFormat) { buffer, when in
            let capacity = AVAudioFrameCount(Double(buffer.frameLength) * Self.rate / inputFormat.sampleRate) + 32
            guard let voice = AVAudioPCMBuffer(pcmFormat: voiceFormat, frameCapacity: capacity) else { return }
            var given = false
            converter.convert(to: voice, error: nil) { _, status in
                if given {
                    status.pointee = .noDataNow
                    return nil
                }
                given = true
                status.pointee = .haveData
                return buffer
            }
            guard voice.frameLength > 0 else { return }
            var flags = AudioUnitRenderActionFlags()
            var time = AudioTimeStamp()
            time.mHostTime = when.hostTime
            time.mSampleTime = Double(when.sampleTime)
            time.mFlags = [.hostTimeValid, .sampleTimeValid]
            _ = deliver(&flags, &time, 1, voice.frameLength, voice.audioBufferList, nil, nil)
        }
        do {
            try engine.start()
        } catch {
            Self.log.error("Talk: the microphone won't open: \(error.localizedDescription, privacy: .public)")
            input.removeTap(onBus: 0)
            stopTalking()
            return false
        }
        micEngine = engine
        Self.log.info("Talking")
        return true
    }

    /// Closes the microphone; the baby's sound comes back after the echo tail.
    func stopTalking() {
        if let engine = micEngine {
            engine.inputNode.removeTap(onBus: 0)
            engine.stop()
            micEngine = nil
            Self.log.info("Stopped talking")
        }
        let until = mach_absolute_time() + AVAudioTime.hostTime(forSeconds: Self.echoTail)
        mutedUntil.withLock { $0 = until }
    }
}

/// The level of the camera's sound, measured on the audio thread without allocating or waiting:
/// RMS in dBFS over 100 ms windows, kept in a small ring the main thread drains once a second. A
/// window during which the baby's sound was muted (talking, and its echo) is marked as not counting.
final class LevelMeter: @unchecked Sendable {
    /// Samples per window: 100 ms.
    static let window = Int(ViewerAudioDevice.rate / 10)
    /// Windows kept until drained: 6.4 s.
    static let capacity = 64
    /// The quietest level reported (digital silence).
    static let silence: Float = -120

    // Only touched by the audio thread.
    private var sumOfSquares: Float = 0
    private var samples = 0
    private var mutedWindow = false

    /// Written by the audio thread under `lock`; `nan` marks a window that doesn't count.
    private let ring = UnsafeMutablePointer<Float>.allocate(capacity: capacity)
    /// How many windows have been written, and how many drained.
    private struct Counts {
        var written = 0
        var drained = 0
    }

    private let lock = OSAllocatedUnfairLock(initialState: Counts())

    deinit {
        ring.deallocate()
    }

    /// On the audio thread, with each chunk handed to the speaker.
    func measure(_ chunk: UnsafePointer<Int16>, count: Int, muted: Bool) {
        if muted { mutedWindow = true }
        var sum: Float = 0
        for i in 0..<count {
            let sample = Float(chunk[i]) / 32768
            sum += sample * sample
        }
        sumOfSquares += sum
        samples += count
        guard samples >= Self.window else { return }
        let mean = sumOfSquares / Float(samples)
        let level = mutedWindow ? Float.nan : (mean > 0 ? max(10 * log10(mean), Self.silence) : Self.silence)
        sumOfSquares = 0
        samples = 0
        mutedWindow = false
        let ring = ring
        lock.withLockUnchecked { counts in
            ring[counts.written % Self.capacity] = level
            counts.written += 1
        }
    }

    /// The latest window: its level, or nil if it didn't count (or there's none yet).
    var latest: Float? {
        let ring = ring
        let level = lock.withLockUnchecked { counts in
            counts.written > 0 ? ring[(counts.written - 1) % Self.capacity] : Float.nan
        }
        return level.isNaN ? nil : level
    }

    /// The windows measured since the last call, oldest first (at most the last 6.4 s); nil for the
    /// ones that don't count.
    func drain() -> [Float?] {
        let ring = ring
        // Allocated before taking the lock, so the audio thread never waits on an allocation.
        var levels: [Float] = []
        levels.reserveCapacity(Self.capacity)
        lock.withLockUnchecked { counts in
            let first = max(counts.drained, counts.written - Self.capacity)
            for index in first..<counts.written { levels.append(ring[index % Self.capacity]) }
            counts.drained = counts.written
        }
        return levels.map { $0.isNaN ? nil : $0 }
    }
}
