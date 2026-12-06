import AVFoundation
import os
import WebRTC

/// La sesión de audio del espectador: grabar y reproducir, por el altavoz. El micrófono solo se abre
/// mientras se mantiene pulsado "Hablar" (el punto naranja de iOS solo sale entonces).
enum ViewerAudioSession {
    static func activate() throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothA2DP])
        // Con una sesión que graba, iOS calla las vibraciones (y "Hablar" vibra al pulsar y soltar).
        try session.setAllowHapticsAndSystemSoundsDuringRecording(true)
        try session.setPreferredSampleRate(ViewerAudioDevice.rate)
        try session.setActive(true)
    }
}

/// El sonido del espectador, con AVAudioEngine.
///
/// El audio de WebRTC por defecto es el de las llamadas (VoiceProcessingIO): abre el micrófono y la
/// cancelación de eco desde el principio, y arrancarlo bloqueaba el hilo de red de WebRTC varios
/// segundos (sin vídeo) hasta que iOS cerraba la app. Aquí:
/// - Reproduce lo que llega de la cámara (y lo pasa a quien grabe un vídeo).
/// - Solo mientras se habla, abre el micrófono con otro motor y entrega la voz a WebRTC. El sonido
///   del bebé se calla entonces (y medio segundo después), para que no se acople: como un walkie.
///
/// WebRTC llama a estos métodos desde su propio hilo; el bloque de render, desde el de audio.
final class ViewerAudioDevice: NSObject, RTCAudioDevice {
    static let shared = ViewerAudioDevice()

    /// Lo que se va reproduciendo, para grabar: muestras de 16 bits, cuántas y su hora (host time).
    typealias Sink = @Sendable (UnsafePointer<Int16>, Int, UInt64) -> Void

    private static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "audio")
    static let rate = 48_000.0
    /// Fotogramas que se piden a WebRTC de una vez (el render los trocea si pide más).
    private static let chunk = 1024
    /// Tras soltar "Hablar", el sonido del bebé sigue callado este rato: lo que aún suena de tu voz
    /// en la cámara vuelve por su micrófono.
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
    /// Hasta cuándo (host time) se calla el sonido del bebé.
    private let mutedUntil = OSAllocatedUnfairLock<UInt64>(initialState: 0)
    private let sink = OSAllocatedUnfairLock<Sink?>(initialState: nil)
    /// Muestras de 16 bits que da WebRTC, antes de pasarlas a coma flotante.
    private let scratch = UnsafeMutablePointer<Int16>.allocate(capacity: chunk)

    deinit {
        scratch.deallocate()
    }

    /// Quien graba recibe desde ahora lo que suena (sin el silencio de cuando se habla).
    func setSink(_ sink: Sink?) {
        self.sink.withLock { $0 = sink }
    }

    // MARK: Formato (WebRTC da y recibe 16 bits, entrelazado)

    var deviceInputSampleRate: Double { Self.rate }
    var inputIOBufferDuration: TimeInterval { 0.01 }
    var inputNumberOfChannels: Int { 1 }
    var inputLatency: TimeInterval { 0 }
    var deviceOutputSampleRate: Double { Self.rate }
    var outputIOBufferDuration: TimeInterval { AVAudioSession.sharedInstance().ioBufferDuration }
    var outputNumberOfChannels: Int { 1 }
    var outputLatency: TimeInterval { AVAudioSession.sharedInstance().outputLatency }

    // MARK: Ciclo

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
            Self.log.error("No se puede activar la sesión de audio: \(error.localizedDescription, privacy: .public)")
            return false
        }

        let engine = AVAudioEngine()
        guard let format = AVAudioFormat(standardFormatWithSampleRate: Self.rate, channels: 1) else { return false }
        let scratch = scratch
        let mutedUntil = mutedUntil
        let sink = sink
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
            Self.log.error("No arranca el audio: \(error.localizedDescription, privacy: .public)")
            return false
        }
        lock.withLock {
            self.engine = engine
            playing = true
        }
        watch(engine)
        Self.log.info("Reproduciendo")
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

    /// Una llamada, o cambiar de auriculares a altavoz, para el motor: se vuelve a arrancar.
    private func watch(_ engine: AVAudioEngine) {
        let center = NotificationCenter.default
        let restart: (Notification) -> Void = { [weak self, weak engine] _ in
            guard let self, let engine, lock.withLock({ self.engine === engine }), !engine.isRunning else { return }
            try? AVAudioSession.sharedInstance().setActive(true)
            do {
                try engine.start()
            } catch {
                Self.log.error("No vuelve el audio: \(error.localizedDescription, privacy: .public)")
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

    // MARK: Hablar

    /// WebRTC "graba" en cuanto hay pista de voz, pero el micrófono no se abre hasta `startTalking`.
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

    /// Abre el micrófono y calla el sonido del bebé. Desde el hilo principal, con permiso de micrófono.
    func startTalking() -> Bool {
        guard micEngine == nil else { return true }
        guard let delegate = lock.withLock({ recording ? delegate : nil }) else {
            Self.log.error("Hablar: WebRTC no tiene pista de voz")
            return false
        }
        mutedUntil.withLock { $0 = .max }
        let deliver = delegate.deliverRecordedData
        // El micrófono entrega desde otro hilo que la vez anterior: WebRTC lo tiene que saber.
        delegate.dispatchAsync { delegate.notifyAudioInputInterrupted() }

        let engine = AVAudioEngine()
        let input = engine.inputNode
        let inputFormat = input.outputFormat(forBus: 0)
        guard inputFormat.sampleRate > 0, inputFormat.channelCount > 0,
              let voiceFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: Self.rate, channels: 1, interleaved: true),
              let converter = AVAudioConverter(from: inputFormat, to: voiceFormat)
        else {
            Self.log.error("Hablar: el micrófono no tiene formato")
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
            Self.log.error("Hablar: no se abre el micrófono: \(error.localizedDescription, privacy: .public)")
            input.removeTap(onBus: 0)
            stopTalking()
            return false
        }
        micEngine = engine
        Self.log.info("Hablando")
        return true
    }

    /// Cierra el micrófono; el sonido del bebé vuelve tras la cola del eco.
    func stopTalking() {
        if let engine = micEngine {
            engine.inputNode.removeTap(onBus: 0)
            engine.stop()
            micEngine = nil
            Self.log.info("Deja de hablar")
        }
        let until = mach_absolute_time() + AVAudioTime.hostTime(forSeconds: Self.echoTail)
        mutedUntil.withLock { $0 = until }
    }
}
