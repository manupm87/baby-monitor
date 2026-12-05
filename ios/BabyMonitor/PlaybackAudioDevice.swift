import AVFoundation
import os
import WebRTC

/// El sonido del espectador: solo reproduce, con AVAudioEngine.
///
/// El audio de WebRTC por defecto es el de las llamadas (VoiceProcessingIO): abre también el
/// micrófono y la cancelación de eco. El espectador no graba nada, así que no lo necesita, y
/// arrancarlo bloqueaba el hilo de red de WebRTC varios segundos (sin vídeo) hasta que iOS
/// cerraba la app. Así además no pide permiso de micrófono y puede sonar en segundo plano.
///
/// WebRTC llama a estos métodos desde su propio hilo; el bloque de render, desde el de audio.
final class PlaybackAudioDevice: NSObject, RTCAudioDevice {
    private static let log = Logger(subsystem: "com.manupm87.babymonitor", category: "audio")
    private static let rate = 48_000.0
    /// Fotogramas que se piden a WebRTC de una vez (el render los trocea si pide más).
    private static let chunk = 1024

    private let lock = NSLock()
    private var delegate: RTCAudioDeviceDelegate?
    private var engine: AVAudioEngine?
    private var observers: [NSObjectProtocol] = []
    private var playoutInitialized = false
    private var playing = false
    private var recordingInitialized = false
    private var recording = false
    /// Muestras de 16 bits que da WebRTC, antes de pasarlas a coma flotante.
    private let scratch = UnsafeMutablePointer<Int16>.allocate(capacity: chunk)

    deinit {
        scratch.deallocate()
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
        lock.withLock {
            delegate = nil
            playoutInitialized = false
            recordingInitialized = false
            recording = false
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
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default)
            try session.setPreferredSampleRate(Self.rate)
            try session.setActive(true)
        } catch {
            Self.log.error("No se puede activar la sesión de audio: \(error.localizedDescription, privacy: .public)")
            return false
        }

        let engine = AVAudioEngine()
        guard let format = AVAudioFormat(standardFormatWithSampleRate: Self.rate, channels: 1) else { return false }
        let scratch = scratch
        let source = AVAudioSourceNode(format: format) { _, timestamp, frameCount, buffers in
            let out = UnsafeMutableAudioBufferListPointer(buffers)
            guard let samples = out.first?.mData?.assumingMemoryBound(to: Float.self) else { return noErr }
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
                for i in 0..<frames {
                    samples[done + i] = status == noErr ? Float(scratch[i]) / 32768 : 0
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

    // MARK: Grabar: el espectador no graba. Se acepta sin abrir el micrófono.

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
}
