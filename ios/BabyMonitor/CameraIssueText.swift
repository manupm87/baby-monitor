import BabyMonitorKit
import Foundation

/// The texts shown on screen. They live in the app (not in `BabyMonitorKit`) so they can be localized.
extension CameraIssue {
    /// A whole sentence, with its final period: it reads well on its own and after "Sound only, no
    /// picture." or "The camera has stopped streaming."
    var localizedSentence: String {
        switch self {
        case .background:
            String(localized: "The camera is in the background or locked.", comment: "Why the camera sends no picture")
        case .cameraInUse:
            String(localized: "Another app is using the camera.", comment: "Why the camera sends no picture")
        case .splitView:
            String(localized: "The camera pauses in Split View or Slide Over.", comment: "Why the camera sends no picture")
        case .overheated:
            String(localized: "The camera has overheated.", comment: "Why the camera sends no picture")
        case .cameraInterrupted:
            String(localized: "The camera was interrupted.", comment: "Why the camera sends no picture")
        case .cameraDenied:
            String(localized: "Camera access is off.", comment: "Why the camera sends no picture")
        case .noCamera:
            String(localized: "The device has no camera.", comment: "Why the camera sends no picture")
        case .cameraUnavailable:
            String(localized: "The camera couldn’t be opened. Another app may be using it.", comment: "Why the camera sends no picture")
        case .cameraFailed:
            String(localized: "The camera failed and is being reopened.", comment: "Why the camera sends no picture")
        case .microphoneInterrupted:
            String(localized: "A call or another app is using the microphone.", comment: "Why the camera sends no sound")
        }
    }

    /// What a heartbeat says about why there's no sound or no picture, in this device's language: from
    /// its `cause` when this version knows it, else the camera's own `reason` text (in the camera's
    /// language: an older camera, or a cause from a newer one). Nil if it says nothing.
    static func explanation(of beat: Beat) -> String? {
        explanation(cause: beat.cause, reason: beat.reason)
    }

    static func explanation(cause: String?, reason: String?) -> String? {
        if let issue = cause.flatMap(CameraIssue.init(rawValue:)) { return issue.localizedSentence }
        guard let text = reason?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return nil }
        return text.hasSuffix(".") ? text : text + "."
    }
}
