import Foundation
import Security

/// What native code needs to call the Tavshil REST API (`/v1`). Minted by the phone app on sign-in (a dedicated
/// write key named "Apple Watch and widgets"), kept in the shared keychain, and sent to the Watch in the
/// WatchConnectivity application context. See docs/apple-devices.md.
struct Credentials: Codable, Equatable, Sendable {
  /// The API origin, e.g. `https://tavshil.baderech.app` (no trailing path).
  var apiUrl: String
  /// `tsk_...`, sent as `Authorization: Bearer`.
  var key: String
  /// The key's id, so the phone can revoke it on sign-out.
  var keyId: String
  /// The household's IANA time zone, for anything that needs "today" (never the device's zone).
  var householdTimeZone: String?
}

/// The keychain item that holds `Credentials`: service `tavshil.devices`, account `credentials`, in the access group
/// `$(AppIdentifierPrefix)com.beezyworks.tavshil.shared` that the app and the shopping widget both list in their
/// entitlements. The Watch has its own keychain (no sharing with the phone); there the item lives in
/// `$(AppIdentifierPrefix)com.beezyworks.tavshil.watch.shared`, shared by the Watch app and its complications.
///
/// The Expo module `modules/tavshil-devices` writes the same item from the app (`KeychainWriter.swift`); keep the
/// service, account and access group in step.
enum CredentialStore {
  static let service = "tavshil.devices"
  static let account = "credentials"
  #if os(watchOS)
    /// The Watch has its own keychain, shared only between the Watch app and its complications.
    static let groupSuffix = "com.beezyworks.tavshil.watch.shared"
  #else
    static let groupSuffix = "com.beezyworks.tavshil.shared"
  #endif

  static func load() -> Credentials? {
    for group in groups {
      var query = base(group)
      query[kSecReturnData as String] = true
      query[kSecMatchLimit as String] = kSecMatchLimitOne
      var out: CFTypeRef?
      if SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data,
        let creds = try? JSONDecoder().decode(Credentials.self, from: data)
      {
        return creds
      }
    }
    return nil
  }

  @discardableResult
  static func save(_ creds: Credentials) -> Bool {
    guard let data = try? JSONEncoder().encode(creds) else { return false }
    clear()
    for group in groups {
      var item = base(group)
      item[kSecValueData as String] = data
      item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
      if SecItemAdd(item as CFDictionary, nil) == errSecSuccess { return true }
    }
    return false
  }

  static func clear() {
    for group in groups { SecItemDelete(base(group) as CFDictionary) }
  }

  private static func base(_ group: String?) -> [String: Any] {
    var q: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
    ]
    if let group { q[kSecAttrAccessGroup as String] = group }
    return q
  }

  /// The access groups to try, shared one first; `nil` is the app's default group (an unsigned simulator build has no
  /// entitlements, so the shared group is refused there). Also used by `SharedDefaults` for the caches.
  static var groups: [String?] {
    if let g = sharedGroup { return [g, nil] }
    return [nil]
  }

  private static var sharedGroup: String? {
    guard let prefix = appIdentifierPrefix else { return nil }
    return prefix + groupSuffix
  }

  /// `AB366ZP245.`: the team prefix, learned from the access group the keychain gives a throwaway item (the same
  /// trick every keychain-sharing app uses, since `$(AppIdentifierPrefix)` only exists at build time).
  private static let appIdentifierPrefix: String? = {
    var query: [String: Any] = [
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
