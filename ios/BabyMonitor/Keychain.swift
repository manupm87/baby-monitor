import BabyMonitorKit
import Foundation
import Security

/// La clave de casa en el llavero, solo en este dispositivo (no viaja a iCloud ni a copias de otro iPhone).
enum Keychain {
    private static let service = "com.manupm87.babymonitor"
    private static let account = "casa"

    private static var query: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
    }

    static func loadHouseKey() -> HouseKey? {
        var request = query
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(request as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data
        else { return nil }
        return HouseKey(data: data)
    }

    static func saveHouseKey(_ key: HouseKey) {
        SecItemDelete(query as CFDictionary)
        var item = query
        item[kSecValueData as String] = key.data
        // Disponible tras el primer desbloqueo: la cámara puede volver a abrirse con el móvil bloqueado.
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(item as CFDictionary, nil)
    }

    static func deleteHouseKey() {
        SecItemDelete(query as CFDictionary)
    }
}
