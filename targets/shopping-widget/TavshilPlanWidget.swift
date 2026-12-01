import SwiftUI
import WidgetKit

let planWidgetKind = "TavshilPlan"

// MARK: - Timeline

enum PlanState {
  case signedOut
  /// From the server, or (`stale`) from the cache when it could not be reached.
  case plan(UpNext, stale: Bool)
  /// Signed in but nothing cached and no connection yet.
  case unavailable
}

struct PlanEntry: TimelineEntry {
  let date: Date
  let state: PlanState
}

/// Fetches `GET /v1/up-next` itself, so the widget is right on Sunday evening without the app being opened.
struct PlanProvider: TimelineProvider {
  /// How often to ask the server. The app also reloads the widget when the plan or prep changes.
  static let refresh: TimeInterval = 20 * 60

  func placeholder(in context: Context) -> PlanEntry {
    PlanEntry(date: Date(), state: .plan(.sample, stale: false))
  }

  func getSnapshot(in context: Context, completion: @escaping (PlanEntry) -> Void) {
    if context.isPreview {
      completion(placeholder(in: context))
      return
    }
    Task { completion(PlanEntry(date: Date(), state: await load())) }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<PlanEntry>) -> Void) {
    Task {
      let state = await load()
      var wait: TimeInterval
      switch state {
      case .signedOut: wait = 60 * 60
      case .unavailable: wait = 5 * 60
      case .plan(let plan, let stale):
        wait = stale ? 5 * 60 : Self.refresh
        // The meal drops off "next" the minute it starts: look again then rather than up to 20 minutes later.
        if let over = plan.mealStart(timeZone: CredentialStore.load()?.householdTimeZone) {
          let until = over.timeIntervalSinceNow + 60
          if until > 30 { wait = min(wait, until) }
        }
      }
      completion(Timeline(entries: [PlanEntry(date: Date(), state: state)], policy: .after(Date().addingTimeInterval(wait))))
    }
  }

  private func load() async -> PlanState {
    guard let api = TavshilAPI.current() else { return .signedOut }
    do {
      let (fresh, raw) = try await api.upNextRaw()
      PlanWidgetCache.save(raw)
      return .plan(fresh, stale: false)
    } catch TavshilAPIError.signedOut {
      return .signedOut
    } catch {
      // A cached answer from another day would show last week's meal: only use today's.
      guard let cached = PlanWidgetCache.load(), cached.isToday(timeZone: api.credentials.householdTimeZone) else {
        return .unavailable
      }
      return .plan(cached, stale: true)
    }
  }
}

extension UpNext {
  /// When the meal starts, in the household's zone (nil without a date or time).
  func mealStart(timeZone: String?) -> Date? {
    guard let date = meal?.date, let minutes = meal?.time else { return nil }
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = timeZone.flatMap(TimeZone.init(identifier:)) ?? .current
    let parts = date.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3 else { return nil }
    return cal.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: minutes / 60, minute: minutes % 60))
  }

  /// Whether this answer was for the household's today (so a cached one is not last week's).
  func isToday(timeZone: String?) -> Bool {
    var cal = Calendar(identifier: .gregorian)
    cal.timeZone = timeZone.flatMap(TimeZone.init(identifier:)) ?? .current
    let c = cal.dateComponents([.year, .month, .day], from: Date())
    return today == String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
  }

  static let sample = UpNext(
    meal: UpNextMeal(
      id: "sample", time: 1140, label: "Tonight’s dinner", title: "Roast chicken",
      mainDish: UpNextDish(title: "Roast chicken", versionId: "v"), startAt: "4:30 PM", people: 6),
    today: nil,
    prep: UpNextPrep(
      left: 2,
      tasks: [
        UpNextPrepTask(key: "1", start: 990, text: "Cook Roast chicken", sub: "Friday dinner", done: false, versionId: "v"),
        UpNextPrepTask(key: "2", start: 1050, text: "Make the salad", sub: "Friday dinner", done: false, versionId: nil),
        UpNextPrepTask(key: "3", start: 900, text: "Set the table", sub: "Friday dinner", done: true, versionId: nil),
      ]))
}

// MARK: - Widget

struct TavshilPlanWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: planWidgetKind, provider: PlanProvider()) { entry in
      PlanWidgetView(entry: entry)
    }
    .configurationDisplayName("Tavshil")
    .description("What you cook next, with a Cook button, and today’s prep.")
    .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
  }
}
