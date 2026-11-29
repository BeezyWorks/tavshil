import Foundation
import Security

/// Writes the device credentials into the keychain item that the shopping widget reads. The widget's side is
/// `targets/_shared/Credentials.swift` (`CredentialStore`): keep the service, account, access group and JSON shape in
/// step. (That file is compiled into the app target, this module is a separate pod, so they cannot share the type.)
enum KeychainWriter {
  static let service = "tavshil.devices"
  static let account = "credentials"
  static let groupSuffix = "com.beezyworks.tavshil.shared"

  /// Stores `json` (`{ apiUrl, key, keyId, householdTimeZone }`), or removes the item when nil.
  @discardableResult
  static func write(_ json: String?) -> Bool {
    for group in groups { SecItemDelete(query(group) as CFDictionary) }
    guard let json, let data = json.data(using: .utf8) else { return true }
    for group in groups {
      var item = query(group)
      item[kSecValueData as String] = data
      item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
      if SecItemAdd(item as CFDictionary, nil) == errSecSuccess { return true }
    }
    return false
  }

  /// Forgets the widget's cached list, pending ticks and up next: every item of `SharedDefaults`'s service
  /// (`tavshil.cache` in `targets/_shared/Cache.swift`).
  static func clearCache() {
    for group in groups {
      var q: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "tavshil.cache",
      ]
      if let group { q[kSecAttrAccessGroup as String] = group }
      SecItemDelete(q as CFDictionary)
    }
  }

  private static func query(_ group: String?) -> [String: Any] {
    var q: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
    ]
    if let group { q[kSecAttrAccessGroup as String] = group }
    return q
  }

  /// The shared group first; the default group as a fallback for an unsigned simulator build, which has no entitlements.
  private static var groups: [String?] {
    if let prefix { return [prefix + groupSuffix, nil] }
    return [nil]
  }

  /// `AB366ZP245.`, learned from the access group of a throwaway keychain item.
  private static let prefix: String? = {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: "prefix-probe",
      kSecReturnAttributes as String: true,
    ]
    var out: CFTypeRef?
    var status = SecItemCopyMatching(query as CFDictionary, &out)
    if status == errSecItemNotFound {
      var add = query
      add.removeValue(forKey: kSecReturnAttributes as String)
      add[kSecValueData as String] = Data()
      add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
      if SecItemAdd(add as CFDictionary, nil) == errSecSuccess {
        status = SecItemCopyMatching(query as CFDictionary, &out)
      }
    }
    guard status == errSecSuccess, let attrs = out as? [String: Any],
      let group = attrs[kSecAttrAccessGroup as String] as? String,
      let dot = group.firstIndex(of: "."), dot != group.startIndex
    else { return nil }
    return String(group[...dot])
  }()
}
