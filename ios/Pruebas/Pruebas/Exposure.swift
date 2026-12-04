import AVFoundation
import Foundation

// Exposición manual y lentes, para la prueba del modo noche.
enum Exposure {
    // Lentes traseras que tiene el dispositivo.
    static func rearLenses() -> [AVCaptureDevice] {
        AVCaptureDevice.DiscoverySession(
            deviceTypes: [.builtInWideAngleCamera, .builtInUltraWideCamera, .builtInTelephotoCamera],
            mediaType: .video,
            position: .back
        ).devices
    }

    // Formato que usa la app: 1280×720; entre los que hay, el de exposición máxima más larga.
    static func captureFormat(for device: AVCaptureDevice) -> AVCaptureDevice.Format? {
        let formats = device.formats
        let hd = formats.filter { format in
            let dims = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
            return dims.width == 1280 && dims.height == 720
        }
        if let best = hd.max(by: { CMTimeGetSeconds($0.maxExposureDuration) < CMTimeGetSeconds($1.maxExposureDuration) }) {
            return best
        }
        // Sin 1280×720: el más cercano en número de píxeles.
        return formats.min(by: { a, b in
            let da = CMVideoFormatDescriptionGetDimensions(a.formatDescription)
            let db = CMVideoFormatDescriptionGetDimensions(b.formatDescription)
            return abs(Int(da.width) * Int(da.height) - 921_600) < abs(Int(db.width) * Int(db.height) - 921_600)
        })
    }

    // fps fijos y, si se piden, duración e ISO fijos (nil = automático). Con
    // freeMaxFrameDuration (refuerzo de poca luz) solo se fija el máximo de fps: el sistema puede
    // bajar de fps para alargar la exposición.
    static func apply(device: AVCaptureDevice, fps: Int, duration: CMTime?, iso: Float?, freeMaxFrameDuration: Bool = false) {
        let format = device.activeFormat
        let ranges = format.videoSupportedFrameRateRanges
        let minFps = Int((ranges.map(\.minFrameRate).min() ?? 1).rounded(.up))
        let maxFps = Int((ranges.map(\.maxFrameRate).max() ?? 30).rounded(.down))
        let usedFps = max(minFps, min(maxFps, fps))
        let frame = CMTimeMake(value: 1, timescale: Int32(usedFps))
        var requested = "pedido: \(fps) fps (\(usedFps) dentro del formato), duración \(duration.map { seconds($0) } ?? "auto"), ISO \(iso.map { String(format: "%.0f", $0) } ?? "auto")\(freeMaxFrameDuration ? ", máximo de duración de fotograma libre" : "")"
        do {
            try device.lockForConfiguration()
            defer { device.unlockForConfiguration() }
            device.activeVideoMinFrameDuration = frame
            device.activeVideoMaxFrameDuration = freeMaxFrameDuration ? .invalid : frame
            if duration == nil && iso == nil {
                if device.isExposureModeSupported(.continuousAutoExposure) {
                    device.exposureMode = .continuousAutoExposure
                }
            } else if device.isExposureModeSupported(.custom) {
                var usedDuration = AVCaptureDevice.currentExposureDuration
                if let duration {
                    // Limitada a 1/fps y a lo que admite el formato.
                    usedDuration = CMTimeMinimum(duration, frame)
                    usedDuration = CMTimeMinimum(usedDuration, format.maxExposureDuration)
                    usedDuration = CMTimeMaximum(usedDuration, format.minExposureDuration)
                    requested += " → duración aplicada \(seconds(usedDuration))"
                }
                var usedIso = AVCaptureDevice.currentISO
                if let iso {
                    usedIso = max(format.minISO, min(format.maxISO, iso))
                }
                device.setExposureModeCustom(duration: usedDuration, iso: usedIso, completionHandler: nil)
            } else {
                requested += " (exposición manual no admitida)"
            }
        } catch {
            Log.shared.add("Exposición: no se pudo bloquear el dispositivo: \(error)")
            return
        }
        Log.shared.add("Exposición \(requested)")
        // Lo que dice el dispositivo después, cuando ya ha tenido tiempo de aplicarlo.
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
            Log.shared.add("Exposición real: \(current(device))")
        }
    }

    static func setLowLightBoost(device: AVCaptureDevice, on: Bool) {
        guard device.isLowLightBoostSupported else {
            Log.shared.add("Refuerzo de poca luz: no lo tiene \(device.localizedName)")
            return
        }
        do {
            try device.lockForConfiguration()
            device.automaticallyEnablesLowLightBoostWhenAvailable = on
            device.unlockForConfiguration()
        } catch {
            Log.shared.add("Refuerzo de poca luz: no se pudo bloquear el dispositivo: \(error)")
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) {
            Log.shared.add("Refuerzo de poca luz pedido \(on): automático=\(device.automaticallyEnablesLowLightBoostWhenAvailable) activo=\(device.isLowLightBoostEnabled)")
        }
    }

    static func current(_ device: AVCaptureDevice) -> String {
        let modes: [AVCaptureDevice.ExposureMode: String] = [.locked: "fija", .autoExpose: "auto una vez", .continuousAutoExposure: "auto", .custom: "manual"]
        let fpsMin = 1 / CMTimeGetSeconds(device.activeVideoMaxFrameDuration)
        let fpsMax = 1 / CMTimeGetSeconds(device.activeVideoMinFrameDuration)
        return "modo \(modes[device.exposureMode] ?? "?"), duración \(seconds(device.exposureDuration)), ISO \(String(format: "%.0f", device.iso)), fps configurados \(String(format: "%.1f", fpsMin))–\(String(format: "%.1f", fpsMax)), poca luz activo=\(device.isLowLightBoostEnabled)"
    }

    // Del formato que usa la app: ISO mínimo y máximo, exposición máxima, refuerzo de poca luz y
    // las lentes traseras disponibles.
    static func describe(device: AVCaptureDevice) -> String {
        let format = captureFormat(for: device) ?? device.activeFormat
        let dims = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
        let ranges = format.videoSupportedFrameRateRanges.map { String(format: "%.0f–%.0f", $0.minFrameRate, $0.maxFrameRate) }
        let lenses = rearLenses().map { "\($0.localizedName) [\($0.deviceType.rawValue)]" }.joined(separator: ", ")
        return "\(device.localizedName) [\(device.deviceType.rawValue)] formato \(dims.width)x\(dims.height) fps \(ranges.joined(separator: ",")) ISO \(String(format: "%.0f", format.minISO))–\(String(format: "%.0f", format.maxISO)) exposición \(seconds(format.minExposureDuration))–\(seconds(format.maxExposureDuration)) isLowLightBoostSupported=\(device.isLowLightBoostSupported) lentes traseras: \(lenses)"
    }

    static func seconds(_ time: CMTime) -> String {
        let s = CMTimeGetSeconds(time)
        if s > 0 && s < 1 { return String(format: "1/%.0f s", 1 / s) }
        return String(format: "%.3f s", s)
    }
}
