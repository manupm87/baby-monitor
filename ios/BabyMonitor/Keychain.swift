import BabyMonitorKit
import Foundation
import Security

/// The keys in the keychain, on this device only (they don't go to iCloud or to another iPhone's backups).
enum Keychain {
    private static let service = "com.dobratechlabs.babymonitor"

    /// Each device has its own camera key (the one in its QR code) and the key of the camera it watches
    /// as a viewer. Kept apart, a phone that goes from viewer to camera never streams with another
    /// camera's QR code.
    enum Slot: String {
        case camera = "camera"
        case watched = "watched"
    }

    private static func query(_ slot: Slot) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: slot.rawValue,
        ]
    }

    static func loadHouseKey(_ slot: Slot) -> HouseKey? {
        var request = query(slot)
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(request as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data
        else { return nil }
        return HouseKey(data: data)
    }

    static func saveHouseKey(_ key: HouseKey, _ slot: Slot) {
        SecItemDelete(query(slot) as CFDictionary)
        var item = query(slot)
        item[kSecValueData as String] = key.data
        // Available after first unlock: the camera can reopen while the phone is locked.
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(item as CFDictionary, nil)
    }

    static func deleteHouseKey(_ slot: Slot) {
        SecItemDelete(query(slot) as CFDictionary)
    }
}
