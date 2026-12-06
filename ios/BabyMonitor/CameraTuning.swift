import AVFoundation
import WebRTC

/// Night mode: each frame gets more light.
/// - Auto exposure can stretch up to 1/5 s (5 frames per second in low light; with enough light it
///   keeps going up to 15).
/// - The exposure target is raised (+2 EV, or whatever the camera allows).
/// - The system's low-light boost, on cameras that have it.
/// It isn't night vision: with no light at all, nothing shows.
enum NightMode {
    /// Turns night mode on or off. Returns whether the camera accepted it.
    static func apply(_ on: Bool, to device: AVCaptureDevice) -> Bool {
        do {
            try device.lockForConfiguration()
        } catch {
            return false
        }
        defer { device.unlockForConfiguration() }

        let ranges = device.activeFormat.videoSupportedFrameRateRanges
        let slowestRate = ranges.map(\.minFrameRate).min() ?? 30
        let fastestRate = ranges.map(\.maxFrameRate).max() ?? 30
        if device.isLowLightBoostSupported {
            device.automaticallyEnablesLowLightBoostWhenAvailable = on
        }
        if on {
            let slowest = max(slowestRate, 5)
            device.activeVideoMinFrameDuration = CMTime(value: 1, timescale: CMTimeScale(min(15, fastestRate)))
            device.activeVideoMaxFrameDuration = CMTime(value: 1, timescale: CMTimeScale(slowest))
            if device.isExposureModeSupported(.continuousAutoExposure) {
                device.exposureMode = .continuousAutoExposure
            }
            device.setExposureTargetBias(min(2, device.maxExposureTargetBias))
        } else {
            let normal = CMTime(value: 1, timescale: CMTimeScale(min(30, fastestRate)))
            device.activeVideoMinFrameDuration = normal
            device.activeVideoMaxFrameDuration = normal
            device.setExposureTargetBias(0)
        }
        return true
    }
}

/// Keeps the camera app alive in the background by playing silence in a loop.
/// iOS only lets an app keep running in the background if it has active audio. While a viewer is
/// connected there already is some (the microphone), but with no viewers the app would be suspended
/// and stop listening on the Wi-Fi: nobody could connect until it was opened again.
@MainActor
final class BackgroundKeepAlive {
    private var player: AVAudioPlayer?

    func start() {
        guard player == nil else { return }
        RTC.activateCameraAudio()
        guard let player = try? AVAudioPlayer(data: AudioClips.silence, fileTypeHint: AVFileType.wav.rawValue) else { return }
        player.numberOfLoops = -1
        player.play()
        self.player = player
    }

    func stop() {
        player?.stop()
        player = nil
    }
}
