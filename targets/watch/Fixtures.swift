#if DEBUG
  import Foundation

  /// Sample data for `-fixtures` (previews and screenshots).
  enum Fixtures {
    static let list = ShoppingList(
      items: [
        ShoppingItem(key: "a", name: "Chicken thighs", need: "1.5 kg", checked: false, custom: false, staple: false, sectionId: "m"),
        ShoppingItem(key: "b", name: "Challah flour", need: "2 kg", checked: true, custom: false, staple: false, sectionId: "b"),
        ShoppingItem(key: "c", name: "Lemons", need: "4", checked: false, custom: false, staple: false, sectionId: "p"),
        ShoppingItem(key: "d", name: "Parsley", need: "2 bunches", checked: false, custom: false, staple: false, sectionId: "p"),
        ShoppingItem(key: "e", name: "Wine", need: "", checked: false, custom: true, staple: false, sectionId: nil),
        ShoppingItem(key: "f", name: "Olive oil", need: "as needed", checked: false, custom: false, staple: true, sectionId: "b"),
        ShoppingItem(key: "g", name: "Salt", need: "as needed", checked: false, custom: false, staple: true, sectionId: "b"),
      ],
      sections: [
        ShoppingSection(id: "p", name: "Produce", isDefault: false),
        ShoppingSection(id: "m", name: "Butcher", isDefault: false),
        ShoppingSection(id: "b", name: "Bakery", isDefault: false),
      ])

    static let upNext = UpNextInfo(
      kicker: "Friday dinner · 7:00", title: "Roast chicken with lemon", sub: "Start at 4:30 · 8 people",
      cookUrl: "tavshil://cook/1")

    static func timers() -> [WatchTimer] {
      let now = Date().timeIntervalSince1970 * 1000
      return [
        WatchTimer(id: "t1", label: "Roast", recipeTitle: "Roast chicken", endsAt: now + 18 * 60_000, leftSec: 1080, totalSec: 3600, status: "running", ringing: false),
        WatchTimer(id: "t2", label: "Rest the dough", recipeTitle: "Challah", endsAt: nil, leftSec: 600, totalSec: 1200, status: "paused", ringing: false),
        WatchTimer(id: "t3", label: "Rice", recipeTitle: "Pilaf", endsAt: nil, leftSec: 0, totalSec: 900, status: "done", ringing: true),
      ]
    }
  }
#endif
