import Foundation
import Security

/// Where native screens keep what they last saw, so a widget draws at once and offline: keychain items (service
/// `tavshil.cache`, one account per key) in the same shared access group as `CredentialStore`. On iOS the app and the
/// shopping widget share it, on the Watch the Watch app and its complications.
///
/// Not an app group on purpose: Apple's API can't attach an app group to a bundle id, so EAS can't make profiles for
/// app-group targets with the App Store Connect key. Keychain groups need nothing in the portal (the profiles allow
/// `TEAMID.*`). The Expo module clears the whole service on sign-out (`KeychainWriter.clearCache`).
enum SharedDefaults {
  static let store = KeychainDefaults(service: "tavshil.cache")
}

/// The slice of the `UserDefaults` API the caches use, kept in the keychain. Values are property-list encoded.
struct KeychainDefaults: Sendable {
  let service: String

  func object(forKey key: String) -> Any? {
    for group in CredentialStore.groups {
      var q = query(key, group)
      q[kSecReturnData as String] = true
      q[kSecMatchLimit as String] = kSecMatchLimitOne
      var out: CFTypeRef?
      if SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data {
        return try? PropertyListSerialization.propertyList(from: data, format: nil)
      }
    }
    return nil
  }

  func data(forKey key: String) -> Data? { object(forKey: key) as? Data }
  func dictionary(forKey key: String) -> [String: Any]? { object(forKey: key) as? [String: Any] }

  func set(_ value: Any?, forKey key: String) {
    removeObject(forKey: key)
    guard let value,
      let data = try? PropertyListSerialization.data(fromPropertyList: value, format: .binary, options: 0)
    else { return }
    for group in CredentialStore.groups {
      var item = query(key, group)
      item[kSecValueData as String] = data
      item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
      if SecItemAdd(item as CFDictionary, nil) == errSecSuccess { return }
    }
  }

  func removeObject(forKey key: String) {
    for group in CredentialStore.groups { SecItemDelete(query(key, group) as CFDictionary) }
  }

  private func query(_ key: String, _ group: String?) -> [String: Any] {
    var q: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: key,
    ]
    if let group { q[kSecAttrAccessGroup as String] = group }
    return q
  }
}

/// The last "up next" seen (from the server or the phone), for complications.
enum UpNextCache {
  static let key = "tavshil.upnext.cache"

  static func load() -> UpNextInfo? {
    guard let data = SharedDefaults.store.data(forKey: key) else { return nil }
    return try? JSONDecoder().decode(UpNextInfo.self, from: data)
  }

  static func save(_ info: UpNextInfo?) {
    if let info, let data = try? JSONEncoder().encode(info) {
      SharedDefaults.store.set(data, forKey: key)
    } else {
      SharedDefaults.store.removeObject(forKey: key)
    }
  }
}

/// The last `GET /v1/up-next` answer (raw JSON), for the home-screen widget when the server cannot be reached.
enum PlanWidgetCache {
  static let key = "tavshil.planwidget.cache"

  static func load() -> UpNext? {
    guard let data = SharedDefaults.store.data(forKey: key) else { return nil }
    return try? JSONDecoder().decode(UpNext.self, from: data)
  }

  static func save(_ data: Data) { SharedDefaults.store.set(data, forKey: key) }
}

/// The last shopping list seen, plus ticks tapped but not yet confirmed by the server ("pending"), which are laid
/// over whatever the list says so a tap shows at once. Keys are also cleared by the Expo module on sign-out
/// (`TavshilDevicesModule.swift`); keep the names in step.
enum ShoppingCache {
  static let listKey = "tavshil.shopping.cache"
  static let pendingKey = "tavshil.shopping.pending"
  static let touchedKey = "tavshil.shopping.touchedAt"

  static func load() -> ShoppingList? {
    guard let data = SharedDefaults.store.data(forKey: listKey) else { return nil }
    return try? JSONDecoder().decode(ShoppingList.self, from: data)
  }

  static func save(_ list: ShoppingList) {
    if let data = try? JSONEncoder().encode(list) { SharedDefaults.store.set(data, forKey: listKey) }
  }

  static var pending: [String: Bool] {
    get { (SharedDefaults.store.dictionary(forKey: pendingKey) as? [String: Bool]) ?? [:] }
    set { SharedDefaults.store.set(newValue, forKey: pendingKey) }
  }

  /// When the user last tapped a tick. A refresh right after must not overwrite the tap with an older answer.
  static var touchedAt: Date? {
    get { SharedDefaults.store.object(forKey: touchedKey) as? Date }
    set { SharedDefaults.store.set(newValue, forKey: touchedKey) }
  }

  static func clear() {
    for k in [listKey, pendingKey, touchedKey, UpNextCache.key, PlanWidgetCache.key] { SharedDefaults.store.removeObject(forKey: k) }
  }
}
