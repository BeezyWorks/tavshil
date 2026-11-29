import Foundation

/// Where native screens keep what they last saw, so a widget draws at once and offline. One app group,
/// `group.com.beezyworks.tavshil`, on both devices: on iOS the app and the shopping widget share it, on the Watch the
/// Watch app and its complications (each device has its own container, so nothing crosses over). A single
/// registered group lets EAS make every profile with the App Store Connect API key.
enum SharedDefaults {
  static let suite = "group.com.beezyworks.tavshil"
  static var store: UserDefaults { UserDefaults(suiteName: suite) ?? .standard }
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
    for k in [listKey, pendingKey, touchedKey, UpNextCache.key] { SharedDefaults.store.removeObject(forKey: k) }
  }
}
