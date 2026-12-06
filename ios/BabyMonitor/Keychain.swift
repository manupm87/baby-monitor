import BabyMonitorKit
import Foundation
import Security

/// Las claves en el llavero, solo en este dispositivo (no viajan a iCloud ni a copias de otro iPhone).
enum Keychain {
    private static let service = "com.dobratechlabs.babymonitor"

    /// Cada dispositivo tiene su clave de cámara (la de su QR) y la de la cámara que mira como espectador.
    /// Separadas, un móvil que pasa de espectador a cámara nunca emite con el QR de otra cámara.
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
        // Disponible tras el primer desbloqueo: la cámara puede volver a abrirse con el móvil bloqueado.
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(item as CFDictionary, nil)
    }

    static func deleteHouseKey(_ slot: Slot) {
        SecItemDelete(query(slot) as CFDictionary)
    }
}
