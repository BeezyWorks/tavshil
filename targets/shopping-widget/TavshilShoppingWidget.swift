import SwiftUI
import WidgetKit

let shoppingWidgetKind = "TavshilShopping"

@main
struct TavshilWidgets: WidgetBundle {
  var body: some Widget {
    TavshilShoppingWidget()
    TavshilPlanWidget()
  }
}

// MARK: - Timeline

/// What the widget shows right now.
enum ShoppingState {
  /// No credentials, or the server revoked them: "Open Tavshil to sign in".
  case signedOut
  /// A list, from the server or (`stale`) from the cache when the server could not be reached.
  case list(ShoppingList, stale: Bool)
  /// Signed in but nothing cached and no connection yet.
  case unavailable
}

struct ShoppingEntry: TimelineEntry {
  let date: Date
  let state: ShoppingState
}

struct ShoppingProvider: TimelineProvider {
  /// How often to ask the server. The app also reloads the widget whenever its own list changes.
  static let refresh: TimeInterval = 20 * 60
  /// Right after a tap, show the cache (with the tap on it) rather than a possibly older answer from the server.
  static let settle: TimeInterval = 15

  func placeholder(in context: Context) -> ShoppingEntry {
    ShoppingEntry(date: Date(), state: .list(.sample, stale: false))
  }

  func getSnapshot(in context: Context, completion: @escaping (ShoppingEntry) -> Void) {
    if context.isPreview {
      completion(placeholder(in: context))
      return
    }
    Task { completion(ShoppingEntry(date: Date(), state: await load())) }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<ShoppingEntry>) -> Void) {
    Task {
      let state = await load()
      let recentTap = ShoppingCache.touchedAt.map { Date().timeIntervalSince($0) < Self.settle } ?? false
      let wait: TimeInterval
      switch state {
      case .signedOut: wait = 60 * 60
      case .unavailable: wait = 5 * 60
      case .list(_, let stale): wait = recentTap ? Self.settle + 2 : (stale ? 5 * 60 : Self.refresh)
      }
      completion(Timeline(entries: [ShoppingEntry(date: Date(), state: state)], policy: .after(Date().addingTimeInterval(wait))))
    }
  }

  private func load() async -> ShoppingState {
    guard let api = TavshilAPI.current() else { return .signedOut }
    let recentTap = ShoppingCache.touchedAt.map { Date().timeIntervalSince($0) < Self.settle } ?? false
    var stale = false
    if !recentTap {
      do {
        // Taps that never reached the server (offline at the time) go first, so a refresh does not undo them.
        let pending = ShoppingCache.pending
        if !pending.isEmpty {
          let fresh = try await api.setChecked(pending.map { (key: $0.key, checked: $0.value) })
          ShoppingCache.save(fresh)
          ShoppingCache.pending = [:]
        } else {
          ShoppingCache.save(try await api.shopping())
        }
      } catch TavshilAPIError.signedOut {
        return .signedOut
      } catch {
        stale = true
      }
    }
    guard let cached = ShoppingCache.load() else { return .unavailable }
    return .list(cached.applying(ShoppingCache.pending), stale: stale)
  }
}

// MARK: - Widget

struct TavshilShoppingWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: shoppingWidgetKind, provider: ShoppingProvider()) { entry in
      ShoppingWidgetView(entry: entry)
    }
    .configurationDisplayName("Shopping list")
    .description("What is left to buy. Tap an item to tick it off.")
    .supportedFamilies([
      .systemSmall, .systemMedium, .systemLarge,
      .accessoryRectangular, .accessoryCircular, .accessoryInline,
    ])
  }
}

extension ShoppingList {
  /// For the widget gallery.
  static let sample = ShoppingList(
    items: [
      ShoppingItem(key: "1", name: "Challah flour", need: "1 kg", checked: false, custom: false, staple: false, sectionId: nil),
      ShoppingItem(key: "2", name: "Brisket", need: "2 kg", checked: false, custom: false, staple: false, sectionId: nil),
      ShoppingItem(key: "3", name: "Carrots", need: "6", checked: true, custom: false, staple: false, sectionId: nil),
      ShoppingItem(key: "4", name: "Wine", need: "2", checked: false, custom: true, staple: false, sectionId: nil),
      ShoppingItem(key: "5", name: "Salt", need: "1 tsp", checked: false, custom: false, staple: true, sectionId: nil),
    ],
    sections: []
  )
}
