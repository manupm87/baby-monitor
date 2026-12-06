import AVFoundation
import BabyMonitorKit
import Foundation
import Network
import WebRTC

/// Modo espectador: busca la cámara por Bonjour, conecta, recibe vídeo y sonido y vigila los latidos.
/// Si algo se corta, vuelve a buscar sola sin que nadie toque nada.
@Observable @MainActor
final class ViewerController {
    private(set) var status: SignalWatch.Status = .searching
    private(set) var videoTrack: RTCVideoTrack? {
        didSet {
            media.attach(videoTrack)
            pip.attach(videoTrack)
        }
    }
    /// La cámara acepta voz: se le puede hablar.
    private(set) var canTalk = false
    private(set) var talking = false
    let toast = Toast()
    /// La ventana flotante con la imagen, al salir de la app.
    let pip = ViewerPiP()
    /// La Live Activity (pantalla de bloqueo y Dynamic Island).
    private let activity = ViewerActivity()
    /// La última nana pedida, para el botón de la Live Activity.
    private var lastLullaby: Lullaby = .brahms
    private var lastSnapshotRequest: Date?
    /// Cada cuánto se pide una foto pequeña a la cámara para la Live Activity.
    static let snapshotEvery: TimeInterval = 10
    let media: ViewerMedia
    /// Por qué no encuentra la cámara, si tarda.
    private(set) var searchProblem: String?
    /// La otra parte tiene otra versión del protocolo.
    private(set) var versionMismatch = false
    /// Se pidió el modo noche y a los 6 s la cámara no lo ha aplicado.
    private(set) var nightUnsupported = false
    private var nightRequest: (on: Bool, at: Date)?
    /// Suena la alarma (hay pérdida y no se ha silenciado este motivo).
    private(set) var alarmSounding = false
    private var latch = AlarmLatch()
    private var currentLoss: SignalWatch.Loss?
    let audio = ViewerAudio()
    private let notifier = SignalNotifier()
    /// Tu voz hacia la cámara: callada hasta que se mantiene pulsado "Hablar".
    private let voice: RTCAudioTrack
    static let nightAnswerTimeout: TimeInterval = 6

    static let searchHint: TimeInterval = 30

    private let house: HouseKey
    private let deviceID: String
    private let finder: CameraFinder
    private var watch = SignalWatch()
    private var channel: ControlChannel?
    private var link: PeerLink?
    private var ticker: Timer?
    private var searchingSince: Date?
    /// Cuándo se abrió el canal actual: si en 10 s no llega ningún latido, se corta y se busca otra vez.
    private var connectedAt: Date?
    /// Candidatos que llegan antes que la oferta.
    private var earlyCandidates: [Candidate] = []
    private var running = false

    static let firstBeatTimeout: TimeInterval = 10
    /// Con otra versión de la app en la cámara no tiene sentido reintentar cada segundo.
    static let mismatchRetry: TimeInterval = 15

    init(house: HouseKey, deviceID: String) {
        self.house = house
        self.deviceID = deviceID
        finder = CameraFinder(house: house)
        media = ViewerMedia(toast: toast)
        let factory = RTC.viewerFactory
        voice = factory.audioTrack(with: factory.audioSource(with: RTC.constraints), trackId: "voz0")
        voice.isEnabled = false
    }

    /// Lo que suena en la cámara, según el último latido.
    var lullaby: Lullaby? {
        guard case let .live(beat) = status else { return nil }
        return beat.lullaby.flatMap(Lullaby.init)
    }

    /// Pide a la cámara una nana, o que pare (`nil`). Lo que suena llega en el latido.
    func playLullaby(_ lullaby: Lullaby?) {
        channel?.send(.lullaby(lullaby?.rawValue))
    }

    /// Mantener pulsado: abre el micrófono hacia la cámara y calla al bebé en este móvil.
    func talk(_ on: Bool) {
        guard on else { return stopTalking() }
        guard canTalk, !talking else { return }
        switch AVAudioApplication.shared.recordPermission {
        case .granted:
            guard ViewerAudioDevice.shared.startTalking() else { return toast.show("No se puede abrir el micrófono") }
            voice.isEnabled = true
            talking = true
        case .undetermined:
            AVAudioApplication.requestRecordPermission { granted in
                Task { @MainActor in
                    self.toast.show(granted ? "Listo: mantén pulsado para hablar" : Self.micDenied)
                }
            }
        default:
            toast.show(Self.micDenied)
        }
    }

    private static let micDenied = "Sin permiso de micrófono. Actívalo en Ajustes."

    private func stopTalking() {
        guard talking else { return }
        ViewerAudioDevice.shared.stopTalking()
        voice.isEnabled = false
        talking = false
    }

    func start() {
        guard !running else { return }
        running = true
        audio.start()
        notifier.requestPermission()
        activity.start()
        MonitorActions.toggleNight = { [weak self] in
            guard let self, case let .live(beat) = status else { return }
            requestNight(!beat.night)
        }
        MonitorActions.toggleLullaby = { [weak self] in
            guard let self else { return }
            playLullaby(lullaby == nil ? lastLullaby : nil)
        }
        MonitorActions.nextLullaby = { [weak self] in
            guard let self, let current = lullaby,
                  let index = Lullaby.allCases.firstIndex(of: current) else { return }
            playLullaby(Lullaby.allCases[(index + 1) % Lullaby.allCases.count])
        }
        finder.onFound = { [weak self] endpoint in self?.connect(to: endpoint) }
        finder.onProblem = { [weak self] problem in
            switch problem {
            case .localNetworkDenied:
                self?.searchProblem = "Esta app no tiene permiso de red local. Actívalo en Ajustes › Privacidad › Red local."
            case let .failed(error):
                self?.searchProblem = "No se puede buscar en la wifi (\(error))."
            }
        }
        search()
        ticker = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
    }

    /// Pide a la cámara encender o apagar el modo noche; lo aplicado llega en el latido.
    func requestNight(_ on: Bool) {
        nightRequest = (on, Date())
        nightUnsupported = false
        channel?.send(.night(on: on))
    }

    func stop() {
        guard running else { return }
        running = false
        ticker?.invalidate()
        ticker = nil
        finder.stop()
        teardown(sayingBye: true)
        audio.stop()
        notifier.stop()
        pip.stop()
        activity.stop()
        MonitorActions.toggleNight = nil
        MonitorActions.toggleLullaby = nil
        MonitorActions.nextLullaby = nil
        alarmSounding = false
        latch = AlarmLatch()
        currentLoss = nil
    }

    /// Calla la alarma del motivo actual; otro motivo la vuelve a hacer sonar.
    func silenceAlarm() {
        latch.silence()
        refresh()
    }

    private func search() {
        guard running, channel == nil else { return }
        searchingSince = searchingSince ?? Date()
        finder.start()
    }

    private func connect(to endpoint: NWEndpoint) {
        guard running, channel == nil else { return }
        finder.stop()
        let channel = ControlChannel(to: endpoint, house: house, role: .viewer)
        self.channel = channel
        connectedAt = Date()
        channel.onMessage = { [weak self, weak channel] message in
            guard let self, let channel, channel === self.channel else { return }
            handle(message)
        }
        channel.onClose = { [weak self, weak channel] _ in
            guard let self, let channel, channel === self.channel else { return }
            teardown(sayingBye: false)
            // Un momento antes de volver a buscar, para no dar vueltas si la cámara aún se está yendo.
            let delay = versionMismatch ? Self.mismatchRetry : 1
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in self?.search() }
        }
        channel.start()
        channel.send(.hello(Hello(role: .viewer, id: deviceID)))
    }

    private func handle(_ message: Message) {
        switch message {
        case let .hello(hello):
            guard hello.role == .camera else {
                channel?.close()
                return
            }
            versionMismatch = hello.version != protocolVersion
            if versionMismatch { channel?.close() }
        case let .offer(sdp):
            link?.close()
            guard let channel, let link = PeerLink(channel: channel, factory: RTC.viewerFactory) else {
                channel?.close()
                return
            }
            link.onRemoteVideo = { [weak self] track in self?.videoTrack = track }
            link.onVoiceReady = { [weak self] ready in self?.canTalk = ready }
            link.onIceState = { [weak self] state in
                if state == .failed { self?.channel?.close() }
            }
            link.onFailure = { [weak self] in self?.channel?.close() }
            self.link = link
            link.acceptOffer(sdp, voice: voice)
            earlyCandidates.forEach(link.addRemoteCandidate)
            earlyCandidates = []
        case let .candidate(candidate):
            if let link { link.addRemoteCandidate(candidate) } else { earlyCandidates.append(candidate) }
        case let .beat(beat):
            watch.beat(beat, at: Date())
            if let request = nightRequest, beat.night == request.on {
                nightRequest = nil
                nightUnsupported = false
            }
            searchingSince = nil
            searchProblem = nil
            refresh()
        case .bye:
            channel?.close()
        case let .snapshot(jpeg):
            if let jpeg { activity.saveSnapshot(jpeg) }
        case .answer, .night, .lullaby, .unknown:
            break
        }
    }

    private func tick() {
        refresh()
        if let request = nightRequest, Date().timeIntervalSince(request.at) > Self.nightAnswerTimeout {
            nightRequest = nil
            nightUnsupported = request.on
        }
        // Sin latidos: la conexión está muerta aunque TCP no lo sepa todavía. Se corta y se busca otra vez.
        if case .lost(.noBeat) = status, channel != nil { channel?.close() }
        if case let .live(beat) = status, beat.video,
           Date().timeIntervalSince(lastSnapshotRequest ?? .distantPast) >= Self.snapshotEvery {
            lastSnapshotRequest = Date()
            channel?.send(.snapshot(nil))
        }
        if watch.lastBeat == nil, let since = connectedAt, Date().timeIntervalSince(since) > Self.firstBeatTimeout {
            channel?.close()
        }
        if let since = searchingSince, Date().timeIntervalSince(since) > Self.searchHint, searchProblem == nil {
            searchProblem = "No encuentro la cámara. Comprueba que está en modo cámara y que los dos estáis en la misma wifi (no la de invitados)."
        }
    }

    private func refresh() {
        status = watch.status(at: Date(), audioStoppedSince: audio.stoppedSince)
        guard running else { return }
        let loss: SignalWatch.Loss? = if case let .lost(loss) = status { loss } else { nil }
        alarmSounding = latch.update(loss)
        if let loss, loss != currentLoss, alarmSounding { notifier.lost(Self.text(for: loss)) }
        currentLoss = loss
        pip.setNotice(loss.map { _ in "Sin señal" })
        if let lullaby { lastLullaby = lullaby }
        let signal: ViewerActivity.State.Signal = switch status {
        case .searching: .searching
        case let .live(beat): beat.video ? .live : .soundOnly
        case .lost: .lost
        }
        let night = if case let .live(beat) = status { beat.night } else { false }
        activity.update(signal: signal, night: night, lullaby: lullaby?.title)
        audio.alarm(alarmSounding)
        if case .live = status { notifier.update(live: true) } else { notifier.update(live: false) }
    }

    static func text(for loss: SignalWatch.Loss) -> String {
        switch loss {
        case .noBeat: "No llegan noticias de la cámara."
        case let .cameraStopped(reason): reason.map { "La cámara ha dejado de emitir: \($0)" } ?? "La cámara ha dejado de emitir."
        case .disconnected: "Se ha perdido la conexión con la cámara."
        case .audioStopped: "El sonido de este móvil se ha cortado (una llamada u otra app)."
        }
    }

    private func teardown(sayingBye: Bool) {
        stopTalking()
        canTalk = false
        link?.close()
        link = nil
        videoTrack = nil
        channel?.close(sayingBye: sayingBye)
        channel = nil
        connectedAt = nil
        earlyCandidates = []
        watch.disconnected()
        refresh()
    }
}
