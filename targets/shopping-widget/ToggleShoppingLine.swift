import AppIntents
import WidgetKit

/// Runs when a row of the widget is tapped (iOS 17+, in the widget's process). Ticks or unticks the line:
/// 1. the tap is laid over the cached list ("pending") and the widget redraws at once;
/// 2. `PATCH /v1/shopping` makes it real and the answer replaces the cache;
/// 3. if that fails (offline) the tap stays pending and the next refresh retries it.
struct ToggleShoppingLine: AppIntent {
  static let title: LocalizedStringResource = "Tick a shopping item"
  static let description = IntentDescription("Ticks off or unticks an item on the shopping list.")
  static let isDiscoverable = false

  @Parameter(title: "Item") var key: String

  init() {}
  init(key: String) { self.key = key }

  func perform() async throws -> some IntentResult {
    let cached = ShoppingCache.load()?.applying(ShoppingCache.pending)
    let was = cached?.items.first { $0.key == key }?.checked ?? false
    let target = !was

    var pending = ShoppingCache.pending
    pending[key] = target
    ShoppingCache.pending = pending
    ShoppingCache.touchedAt = Date()
    WidgetCenter.shared.reloadTimelines(ofKind: shoppingWidgetKind)

    if let api = TavshilAPI.current() {
      do {
        let fresh = try await api.setChecked([(key: key, checked: target)])
        ShoppingCache.save(fresh)
        var left = ShoppingCache.pending
        // Only forget this tap if no newer tap on the same line replaced it meanwhile.
        if left[key] == target { left.removeValue(forKey: key) }
        ShoppingCache.pending = left
      } catch {
        // Offline or a server hiccup: the tick stays on screen and is retried by the next refresh.
      }
    }
    ShoppingCache.touchedAt = Date()
    WidgetCenter.shared.reloadTimelines(ofKind: shoppingWidgetKind)
    return .result()
  }
}
