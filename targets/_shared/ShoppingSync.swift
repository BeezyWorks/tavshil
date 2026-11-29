import Foundation

/// The shared "tick a line" logic of the Watch app and its complications (the iOS widget has the same steps inline in
/// `ToggleShoppingLine`): a tap is laid over the cached list as a *pending* tick so it shows at once, then pushed to
/// the server; what the server answers replaces the cache. Ticks that could not be sent (offline) stay pending and go
/// out with the next sync. Pure Foundation.
enum ShoppingSync {
  /// What the list says now: the cache with every pending tick on top.
  static func current() -> ShoppingList? {
    ShoppingCache.load()?.applying(ShoppingCache.pending)
  }

  /// Flip one line locally. Returns the new value, or nil when the line is not on the cached list.
  @discardableResult
  static func flip(key: String) -> Bool? {
    guard let item = current()?.items.first(where: { $0.key == key }) else { return nil }
    var pending = ShoppingCache.pending
    pending[key] = !item.checked
    ShoppingCache.pending = pending
    ShoppingCache.touchedAt = Date()
    return !item.checked
  }

  /// Send every pending tick (or just fetch when there are none), keep the answer as the cache and forget the ticks
  /// that went out unless a newer tap on the same line replaced them meanwhile. Throws `TavshilAPIError`.
  @discardableResult
  static func sync(api: TavshilAPI) async throws -> ShoppingList {
    let sent = ShoppingCache.pending
    let list: ShoppingList
    if sent.isEmpty {
      list = try await api.shopping()
    } else {
      list = try await api.setChecked(sent.map { (key: $0.key, checked: $0.value) })
    }
    var left = ShoppingCache.pending
    for (key, value) in sent where left[key] == value { left.removeValue(forKey: key) }
    ShoppingCache.pending = left
    ShoppingCache.save(list)
    return list
  }
}
