import AVFoundation
import BabyMonitorKit
import os

/// Lo que suena en el móvil de la cámara, pedido desde un espectador (o parado en la cámara).
/// En bucle, y se para solo a los 30 min bajando poco a poco.
@Observable @MainActor
final class LullabyPlayer {
    private(set) var playing: Lullaby?
    /// Ha empezado o ha parado algo (para contárselo a los espectadores).
    @ObservationIgnored var onChange: (() -> Void)?

    static let duration: TimeInterval = 30 * 60
    private static let fadeOut: TimeInterval = 8
    private static let log = Logger(subsystem: "com.dobratechlabs.babymonitor", category: "audio")

    @ObservationIgnored private var player: AVAudioPlayer?
    @ObservationIgnored private var timer: Task<Void, Never>?

    func play(_ lullaby: Lullaby?) {
        guard lullaby != playing else { return }
        halt()
        playing = lullaby
        onChange?()
        guard let lullaby else { return }
        Self.log.info("Nana: \(lullaby.rawValue, privacy: .public)")
        Task {
            let clip = await LullabyClips.shared.clip(lullaby)
            guard playing == lullaby, player == nil else { return }
            RTC.activateCameraAudio()
            guard let player = try? AVAudioPlayer(data: clip, fileTypeHint: AVFileType.wav.rawValue) else { return stop() }
            player.numberOfLoops = -1
            player.volume = lullaby == .ruido ? 0.5 : 0.7
            player.play()
            self.player = player
            timer = Task { [weak self] in
                try? await Task.sleep(for: .seconds(Self.duration - Self.fadeOut))
                guard !Task.isCancelled else { return }
                self?.player?.setVolume(0, fadeDuration: Self.fadeOut)
                try? await Task.sleep(for: .seconds(Self.fadeOut))
                guard !Task.isCancelled else { return }
                self?.stop()
            }
        }
    }

    func stop() {
        play(nil)
    }

    private func halt() {
        timer?.cancel()
        timer = nil
        player?.stop()
        player = nil
    }
}

/// Las nanas se generan una vez (caja de música) y se guardan en memoria.
actor LullabyClips {
    static let shared = LullabyClips()
    private var cache: [Lullaby: Data] = [:]

    func clip(_ lullaby: Lullaby) -> Data {
        if let data = cache[lullaby] { return data }
        let data = AudioClips.wav(Self.render(lullaby))
        cache[lullaby] = data
        return data
    }

    private static func render(_ lullaby: Lullaby) -> [Int16] {
        switch lullaby {
        case .brahms: MusicBox.render(Melodies.brahms, beat: 0.5)
        case .estrellita: MusicBox.render(Melodies.twinkle, beat: 0.55)
        case .luna: MusicBox.render(Melodies.moonlight, beat: 0.5)
        case .ruido: SoftNoise.render(seconds: 12)
        }
    }
}

/// Melodías de dominio público, en notas ("C4" = do central) y pulsos (negra = 1).
enum Melodies {
    /// Brahms, "Wiegenlied" (1868).
    static let brahms = """
    E4 .5 E4 .5 G4 1.5 E4 .5 E4 1 G4 2 E4 .5 G4 .5 C5 1 B4 1.5 A4 .5 A4 1 G4 1 D4 .5 E4 .5 \
    F4 1 D4 1 D4 .5 E4 .5 F4 2 D4 .5 F4 .5 B4 .5 A4 .5 G4 1 B4 1 C5 2 C4 .5 C4 .5 \
    C5 2 A4 .5 F4 .5 G4 2 E4 .5 C4 .5 F4 1 G4 1 A4 1 G4 2 C4 .5 C4 .5 \
    C5 2 A4 .5 F4 .5 G4 2 E4 .5 C4 .5 F4 1 E4 1 D4 1 C4 3 - 2
    """

    /// "Ah! vous dirai-je, maman" (s. XVIII), la de "Estrellita, ¿dónde estás?".
    static let twinkle = """
    C4 1 C4 1 G4 1 G4 1 A4 1 A4 1 G4 2 F4 1 F4 1 E4 1 E4 1 D4 1 D4 1 C4 2 \
    G4 1 G4 1 F4 1 F4 1 E4 1 E4 1 D4 2 G4 1 G4 1 F4 1 F4 1 E4 1 E4 1 D4 2 \
    C4 1 C4 1 G4 1 G4 1 A4 1 A4 1 G4 2 F4 1 F4 1 E4 1 E4 1 D4 1 D4 1 C4 2 - 2
    """

    /// "Au clair de la lune" (s. XVIII).
    static let moonlight = """
    C4 1 C4 1 C4 1 D4 1 E4 2 D4 2 C4 1 E4 1 D4 1 D4 1 C4 4 \
    C4 1 C4 1 C4 1 D4 1 E4 2 D4 2 C4 1 E4 1 D4 1 D4 1 C4 4 \
    D4 1 D4 1 D4 1 D4 1 A3 2 A3 2 D4 1 C4 1 B3 1 A3 1 G3 4 \
    C4 1 C4 1 C4 1 D4 1 E4 2 D4 2 C4 1 E4 1 D4 1 D4 1 C4 4 - 2
    """
}

/// Sonido de caja de música: cada nota es un golpe con unos pocos armónicos que se apagan solos.
/// Se toca una octava por encima de lo escrito. La cola del final se suma al principio, para que el
/// bucle no se note.
enum MusicBox {
    static func render(_ melody: String, beat: TimeInterval) -> [Int16] {
        let rate = Double(AudioClips.rate)
        let notes = parse(melody)
        let length = Int(notes.reduce(0) { $0 + $1.beats } * beat * rate)
        var mix = [Float](repeating: 0, count: length)
        var start = 0.0
        for note in notes {
            defer { start += note.beats * beat }
            guard let midi = note.midi else { continue }
            let hz = 440 * pow(2, (Double(midi + 12) - 69) / 12)
            let decay = 0.9 * pow(440 / hz, 0.3)
            let partials: [(ratio: Double, gain: Double, decay: Double)] = [
                (1, 1, decay), (2, 0.3, decay * 0.5), (3, 0.1, decay * 0.3), (4.2, 0.06, decay * 0.2),
            ]
            let first = Int(start * rate)
            let count = Int(min(3, decay * 5) * rate)
            for i in 0..<count {
                let t = Double(i) / rate
                let attack = min(1, t / 0.004)
                var value = 0.0
                for p in partials {
                    value += p.gain * exp(-t / p.decay) * sin(2 * .pi * hz * p.ratio * t)
                }
                mix[(first + i) % length] += Float(value * attack)
            }
        }
        return normalized(mix, peak: 0.5)
    }

    private static func parse(_ melody: String) -> [(midi: Int?, beats: Double)] {
        let words = melody.split(whereSeparator: \.isWhitespace).map(String.init)
        return stride(from: 0, to: words.count - 1, by: 2).map { i in
            (midi(words[i]), Double(words[i + 1]) ?? 1)
        }
    }

    /// "C4" → 60. "-" es un silencio.
    private static func midi(_ name: String) -> Int? {
        let steps: [Character: Int] = ["C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11]
        guard let letter = name.first, let step = steps[letter], let octave = Int(name.dropFirst()) else { return nil }
        return 12 * (octave + 1) + step
    }
}

/// Ruido suave: ruido blanco pasado por un filtro grave (más parecido a la lluvia o un ventilador),
/// con un poco del blanco por encima. El final se funde con el principio para que el bucle no se note.
enum SoftNoise {
    static func render(seconds: Double) -> [Int16] {
        let rate = Double(AudioClips.rate)
        let length = Int(seconds * rate)
        let fade = Int(rate)
        var random = SystemRandomNumberGenerator()
        var low = 0.0
        var raw = [Float](repeating: 0, count: length + fade)
        for i in raw.indices {
            let white = Double.random(in: -1...1, using: &random)
            low = (low + 0.02 * white) / 1.02
            raw[i] = Float(3.5 * low + 0.12 * white)
        }
        for i in 0..<fade {
            let w = Float(i) / Float(fade)
            raw[i] = raw[i] * w + raw[length + i] * (1 - w)
        }
        return normalized(Array(raw[0..<length]), peak: 0.45)
    }
}

private func normalized(_ mix: [Float], peak: Float) -> [Int16] {
    let top = mix.map(abs).max() ?? 1
    let scale = top > 0 ? peak / top * Float(Int16.max) : 0
    return mix.map { Int16(max(-32767, min(32767, $0 * scale))) }
}
