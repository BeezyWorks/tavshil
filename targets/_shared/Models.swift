import Foundation

// The shopping list as the REST API returns it (`GET /v1/shopping`, and the answer to `PATCH /v1/shopping`), cut down
// to what native screens draw. `src/lib/api/adapt.ts` `adaptShopping` is the app's version of the same conversion.

/// `{ text: "2 kg" }`
struct Quantity: Decodable { var text: String }

struct RawShoppingLine: Decodable {
  var key: String
  var manual: Bool?
  var name: String
  var toBuy: [Quantity]?
  var covered: Bool?
  var checked: Bool?
  var staple: Bool?
  var sectionId: String?
}

struct RawShoppingSection: Decodable {
  var id: String
  var name: String
  var isDefault: Bool?
}

struct RawShoppingResponse: Decodable {
  var lines: [RawShoppingLine]
  var sections: [RawShoppingSection]?
}

/// One line to draw.
struct ShoppingItem: Codable, Equatable, Identifiable, Sendable {
  var key: String
  var name: String
  /// "2 kg", "as needed", or "" for something typed in by hand.
  var need: String
  var checked: Bool
  /// Typed in by hand (never a pantry staple).
  var custom: Bool
  /// Salt, oil, sugar: probably already at home, so folded away until you look.
  var staple: Bool
  var sectionId: String?

  var id: String { key }
}

struct ShoppingSection: Codable, Equatable, Identifiable, Sendable {
  var id: String
  var name: String
  var isDefault: Bool
}

struct ShoppingList: Codable, Equatable, Sendable {
  var items: [ShoppingItem]
  /// In the household's order. Empty: no sections set up.
  var sections: [ShoppingSection]
  var fetchedAt: Date

  init(items: [ShoppingItem], sections: [ShoppingSection], fetchedAt: Date = Date()) {
    self.items = items
    self.sections = sections
    self.fetchedAt = fetchedAt
  }

  /// Same rule as `adaptShopping`: a line the meals no longer need disappears, unless someone typed it.
  init(_ raw: RawShoppingResponse, fetchedAt: Date = Date()) {
    items = raw.lines.filter { ($0.manual ?? false) || !($0.covered ?? false) }.map { l in
      let manual = l.manual ?? false
      let qty = l.toBuy ?? []
      return ShoppingItem(
        key: l.key,
        name: l.name,
        need: manual ? "" : (qty.isEmpty ? "as needed" : qty.map(\.text).joined(separator: " + ")),
        checked: l.checked ?? false,
        custom: manual,
        staple: l.staple ?? false,
        sectionId: l.sectionId
      )
    }
    sections = (raw.sections ?? []).map {
      ShoppingSection(id: $0.id, name: $0.name, isDefault: $0.isDefault ?? false)
    }
    self.fetchedAt = fetchedAt
  }
}

// MARK: - Up next (`GET /v1/up-next`)

struct UpNextDish: Decodable, Equatable, Sendable {
  var title: String
  var versionId: String?
}

/// The next meal the household cooks. Every field but the id and title is optional so a server that adds or drops one
/// does not break the Watch.
struct UpNextMeal: Decodable, Equatable, Sendable {
  var id: String
  var date: String?
  /// Minutes past midnight.
  var time: Int?
  var timeText: String?
  var label: String?
  var title: String
  var mainDish: UpNextDish?
  /// When to start cooking, as the server words it ("4:30 PM") or an epoch.
  var startAt: String?
  var people: Int?

  private enum Keys: String, CodingKey {
    case id, date, time, timeText, label, title, mainDish, startAt, people
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    id = try c.decode(String.self, forKey: .id)
    date = try? c.decodeIfPresent(String.self, forKey: .date)
    time = try? c.decodeIfPresent(Int.self, forKey: .time)
    timeText = try? c.decodeIfPresent(String.self, forKey: .timeText)
    label = try? c.decodeIfPresent(String.self, forKey: .label)
    title = (try? c.decodeIfPresent(String.self, forKey: .title)) ?? ""
    mainDish = try? c.decodeIfPresent(UpNextDish.self, forKey: .mainDish)
    if let s = try? c.decodeIfPresent(String.self, forKey: .startAt) {
      startAt = s
    } else if let n = try? c.decodeIfPresent(Double.self, forKey: .startAt) {
      startAt = String(Int(n))
    }
    people = try? c.decodeIfPresent(Int.self, forKey: .people)
  }
}

/// One of today's prep tasks, as `GET /v1/up-next` lists them (`prep.tasks`).
struct UpNextPrepTask: Decodable, Equatable, Sendable, Identifiable {
  var key: String
  /// Minutes past midnight.
  var start: Int
  var text: String
  var sub: String
  var done: Bool
  /// Set on active tasks that have a recipe: opens cooking mode.
  var versionId: String?

  var id: String { key }
}

struct UpNextPrep: Decodable, Equatable, Sendable {
  var left: Int
  var tasks: [UpNextPrepTask]
}

struct UpNext: Decodable, Equatable, Sendable {
  var meal: UpNextMeal?
  var today: String?
  /// Today's prep, for the home-screen widget. Nil from a server that predates it.
  var prep: UpNextPrep?

  private enum Keys: String, CodingKey { case meal, today, prep }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    meal = try? c.decodeIfPresent(UpNextMeal.self, forKey: .meal)
    today = try? c.decodeIfPresent(String.self, forKey: .today)
    prep = try? c.decodeIfPresent(UpNextPrep.self, forKey: .prep)
  }
}

// MARK: - Up next, as shown on small screens

/// "Tonight's dinner · 7:00" / "Roast chicken" / "Start at 4:30 · 6 people". The phone sends this in the Watch context
/// (its `WidgetSnapshot.next`); `init(meal:)` builds the same thing from `GET /v1/up-next`.
struct UpNextInfo: Codable, Equatable, Sendable {
  var kicker: String
  var title: String
  var sub: String
  var cookUrl: String?

  init(kicker: String, title: String, sub: String, cookUrl: String? = nil) {
    self.kicker = kicker
    self.title = title
    self.sub = sub
    self.cookUrl = cookUrl
  }

  init(meal: UpNextMeal) {
    kicker = [meal.label, meal.timeText].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
    title = meal.mainDish?.title ?? meal.title
    var parts: [String] = []
    if let start = meal.startAt, !start.isEmpty { parts.append("Start at \(start)") }
    if let n = meal.people, n > 0 { parts.append(n == 1 ? "1 person" : "\(n) people") }
    sub = parts.joined(separator: " · ")
    cookUrl = nil
  }
}

// Memberwise-style inits for samples and tests (the decoding inits above replace the synthesized ones).
extension UpNextMeal {
  init(
    id: String, date: String? = nil, time: Int? = nil, timeText: String? = nil, label: String? = nil, title: String,
    mainDish: UpNextDish? = nil, startAt: String? = nil, people: Int? = nil
  ) {
    self.id = id
    self.date = date
    self.time = time
    self.timeText = timeText
    self.label = label
    self.title = title
    self.mainDish = mainDish
    self.startAt = startAt
    self.people = people
  }
}

extension UpNext {
  init(meal: UpNextMeal?, today: String?, prep: UpNextPrep?) {
    self.meal = meal
    self.today = today
    self.prep = prep
  }
}
