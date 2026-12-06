import UIKit

/// The system share sheet (Messages, WhatsApp, Mail, Copy…) for the pairing link.
///
/// SwiftUI's `ShareLink` presents from the view that holds it, so it does nothing while that view
/// already presents a sheet (the camera's QR sheet is open most of the time). This presents from the
/// top-most view controller instead, whatever is on screen.
@MainActor
enum ShareSheet {
    /// What gets shared: a line saying what to do with the link, then the link. `babymonitor://` links
    /// aren't tappable in most messaging apps, so the text says how to use it: copy the message and
    /// paste it in the app, which finds the link inside it.
    static func message(for link: URL) -> String {
        String(localized: "To watch the baby from your phone, on the same Wi-Fi: open Monitor, copy this message and tap ••• › Paste Link to Another Camera.\n\(link.absoluteString)",
               comment: "Shared pairing message. The menu item name must match the one in the app.")
    }

    static func share(link: URL) {
        present([message(for: link)])
    }

    static func present(_ items: [Any]) {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let scene = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
        guard var top = scene?.keyWindow?.rootViewController else { return }
        while let presented = top.presentedViewController, !presented.isBeingDismissed {
            top = presented
        }
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        if let popover = sheet.popoverPresentationController {  // iPad: centred, without an arrow
            popover.sourceView = top.view
            popover.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 0, height: 0)
            popover.permittedArrowDirections = []
        }
        top.present(sheet, animated: true)
    }
}
