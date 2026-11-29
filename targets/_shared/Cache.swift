import Foundation

/// Where native screens keep what they last saw, so a widget draws at once and offline. The app group on iOS
/// (`group.com.beezyworks.tavshil`, shared by the app and the shopping widget); plain defaults on the Watch.
enum SharedDefaults {
  static let suite = "group.com.beezyworks.tavshil"
  static var store: UserDefaults {
    #if os(watchOS)
      return .standard
    #else
      return UserDefaults(suiteName: suite) ?? .standard
    #endif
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
    for k in [listKey, pendingKey, touchedKey] { SharedDefaults.store.removeObject(forKey: k) }
  }
}
