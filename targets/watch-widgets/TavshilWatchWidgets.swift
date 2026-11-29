import SwiftUI
import WidgetKit

@main
struct TavshilWatchWidgets: WidgetBundle {
  var body: some Widget {
    TavshilGlanceWidget()
    TavshilWatchShoppingWidget()
  }
}

// MARK: - Data

struct WatchEntry: TimelineEntry {
  let date: Date
  /// Lines left to buy (pantry staples not counted), nil when there is no list.
  let left: Int?
  /// The first things to buy.
  let items: [String]
  let next: UpNextInfo?
  /// Smart Stack: a planned meal is more relevant than a list.
  var relevance: TimelineEntryRelevance? {
    if next != nil { return TimelineEntryRelevance(score: 60) }
    if let left, left > 0 { return TimelineEntryRelevance(score: 25) }
    return TimelineEntryRelevance(score: 5)
  }

  static let sample = WatchEntry(
    date: Date(), left: 5, items: ["Chicken thighs", "Lemons", "Parsley"],
    next: UpNextInfo(kicker: "Friday dinner · 7:00", title: "Roast chicken", sub: "Start at 4:30 · 8 people"))
}

/// What the Watch app last saved in the Watch app group, refreshed from the API when the key in the shared Watch
/// keychain works and the network answers in time; the cache otherwise.
enum WatchData {
  static func cached() -> WatchEntry {
    entry(list: ShoppingSync.current(), next: UpNextCache.load())
  }

  static func fresh() async -> WatchEntry {
    guard var api = TavshilAPI.current() else { return cached() }
    api.timeout = 8
    var list = ShoppingSync.current()
    var next = UpNextCache.load()
    if let l = try? await ShoppingSync.sync(api: api) { list = l.applying(ShoppingCache.pending) }
    if let u = try? await api.upNext() {
      next = u.meal.map { UpNextInfo(meal: $0) }
      UpNextCache.save(next)
    }
    return entry(list: list, next: next)
  }

  private static func entry(list: ShoppingList?, next: UpNextInfo?) -> WatchEntry {
    WatchEntry(
      date: Date(), left: list?.left, items: list?.nextToBuy(3).map(\.name) ?? [], next: next)
  }
}

struct WatchProvider: TimelineProvider {
  func placeholder(in context: Context) -> WatchEntry { .sample }

  func getSnapshot(in context: Context, completion: @escaping (WatchEntry) -> Void) {
    completion(context.isPreview ? .sample : WatchData.cached())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<WatchEntry>) -> Void) {
    Task {
      let entry = await WatchData.fresh()
      completion(Timeline(entries: [entry], policy: .after(Date().addingTimeInterval(30 * 60))))
    }
  }
}

// MARK: - Widgets

/// Next meal, or items left when nothing is planned.
struct TavshilGlanceWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "TavshilWatchGlance", provider: WatchProvider()) { entry in
      GlanceView(entry: entry)
        .widgetURL(URL(string: "tavshil-watch://\(entry.next == nil ? "shopping" : "up-next")"))
        .containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName("Up next")
    .description("The next meal you cook, or what is left to buy.")
    .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner])
  }
}

/// The shopping list.
struct TavshilWatchShoppingWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "TavshilWatchShopping", provider: WatchProvider()) { entry in
      ShoppingGlanceView(entry: entry)
        .widgetURL(URL(string: "tavshil-watch://shopping"))
        .containerBackground(.fill.tertiary, for: .widget)
    }
    .configurationDisplayName("Shopping")
    .description("How many things are left to buy, and the first few.")
    .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner])
  }
}

// MARK: - Views

private func leftText(_ left: Int?) -> String { left.map(String.init) ?? "–" }

private func itemsLeft(_ left: Int?) -> String {
  guard let left else { return "Open Tavshil" }
  return left == 0 ? "Nothing to buy" : (left == 1 ? "1 item left" : "\(left) items left")
}

struct CartCircle: View {
  let left: Int?
  var body: some View {
    ZStack {
      AccessoryWidgetBackground()
      VStack(spacing: 0) {
        Image(systemName: "cart.fill").font(.system(size: 12))
        Text(leftText(left)).font(WatchTheme.display(.title3, weight: .bold)).minimumScaleFactor(0.6)
      }
      .widgetAccentable()
    }
  }
}

struct GlanceView: View {
  @Environment(\.widgetFamily) var family
  let entry: WatchEntry

  var body: some View {
    switch family {
    case .accessoryCircular:
      CartCircle(left: entry.left)
    case .accessoryRectangular:
      if let next = entry.next {
        VStack(alignment: .leading, spacing: 1) {
          Text(next.kicker).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
          Text(next.title).font(WatchTheme.display(.headline)).widgetAccentable().lineLimit(2)
          if !next.sub.isEmpty { Text(next.sub).font(.caption2).foregroundStyle(.secondary).lineLimit(1) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      } else {
        ItemsList(entry: entry)
      }
    case .accessoryInline:
      if let next = entry.next {
        Label(next.title, systemImage: "fork.knife")
      } else {
        Label(itemsLeft(entry.left), systemImage: "cart")
      }
    case .accessoryCorner:
      if let next = entry.next {
        Image(systemName: "fork.knife")
          .font(.title3)
          .widgetAccentable()
          .widgetLabel { Text(next.title) }
      } else {
        Text(leftText(entry.left))
          .font(WatchTheme.display(.title2, weight: .bold))
          .widgetAccentable()
          .widgetCurvesContent()
          .widgetLabel { Text("to buy") }
      }
    default:
      CartCircle(left: entry.left)
    }
  }
}

struct ShoppingGlanceView: View {
  @Environment(\.widgetFamily) var family
  let entry: WatchEntry

  var body: some View {
    switch family {
    case .accessoryCircular:
      CartCircle(left: entry.left)
    case .accessoryRectangular:
      ItemsList(entry: entry)
    case .accessoryInline:
      Label(itemsLeft(entry.left), systemImage: "cart")
    case .accessoryCorner:
      Text(leftText(entry.left))
        .font(WatchTheme.display(.title2, weight: .bold))
        .widgetAccentable()
        .widgetCurvesContent()
        .widgetLabel { Text(entry.items.first ?? "Shopping") }
    default:
      CartCircle(left: entry.left)
    }
  }
}

/// "5 items left" and the first two things on the list.
struct ItemsList: View {
  let entry: WatchEntry
  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      Label(itemsLeft(entry.left), systemImage: "cart.fill")
        .font(WatchTheme.display(.headline))
        .widgetAccentable()
      ForEach(entry.items.prefix(2), id: \.self) { name in
        Text(name).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}
