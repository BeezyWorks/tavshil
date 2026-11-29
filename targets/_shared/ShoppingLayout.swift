import Foundation

// How the shopping list is laid out on small screens: the same rules as `src/features/shopping/model.ts`, which folds
// open pantry staples into one "Probably in the pantry" row, and groups by section like the app's list.

/// A run of lines under one heading (a store or an aisle). `title` is nil when no sections are set up.
struct ShoppingGroup: Equatable, Identifiable {
  var id: String
  var title: String?
  /// Unchecked first, then ticked ones (in the order the list has them).
  var items: [ShoppingItem]
}

/// One line of a widget or watch screen.
enum ShoppingRow: Equatable, Identifiable {
  case header(id: String, title: String)
  case item(ShoppingItem)
  /// "salt, olive oil +4": the staples folded away.
  case pantry(summary: String)
  /// More lines than fit.
  case more(Int)

  var id: String {
    switch self {
    case .header(let id, _): return "h:" + id
    case .item(let i): return "i:" + i.key
    case .pantry: return "pantry"
    case .more: return "more"
    }
  }
}

extension ShoppingList {
  /// Open staples (typed lines never count as staples): "probably in the pantry".
  var pantry: [ShoppingItem] { items.filter { $0.staple && !$0.custom && !$0.checked } }

  /// How many lines are left to buy: unchecked, and not a pantry staple.
  var left: Int { items.filter { !$0.checked && !($0.staple && !$0.custom) }.count }

  /// The first few things still to buy, in list order, for tiny screens.
  func nextToBuy(_ n: Int) -> [ShoppingItem] {
    Array(items.filter { !$0.checked && !($0.staple && !$0.custom) }.prefix(n))
  }

  /// "salt, olive oil, sugar +4"
  var pantrySummary: String {
    let show = 3
    let names = pantry.prefix(show).map { $0.name.lowercased() }
    let rest = pantry.count - show
    return rest > 0 ? names.joined(separator: ", ") + " +\(rest)" : names.joined(separator: ", ")
  }

  /// Sections in the household's order (lines with no section last, under "Other"), pantry staples left out.
  var groups: [ShoppingGroup] {
    let shown = items.filter { !($0.staple && !$0.custom && !$0.checked) }
    func ordered(_ xs: [ShoppingItem]) -> [ShoppingItem] {
      xs.filter { !$0.checked } + xs.filter(\.checked)
    }
    if sections.isEmpty {
      return shown.isEmpty ? [] : [ShoppingGroup(id: "all", title: nil, items: ordered(shown))]
    }
    let known = Set(sections.map(\.id))
    var out = sections.compactMap { s -> ShoppingGroup? in
      let xs = shown.filter { $0.sectionId == s.id }
      return xs.isEmpty ? nil : ShoppingGroup(id: s.id, title: s.name, items: ordered(xs))
    }
    let loose = shown.filter { $0.sectionId == nil || !known.contains($0.sectionId!) }
    if !loose.isEmpty { out.append(ShoppingGroup(id: "other", title: "Other", items: ordered(loose))) }
    return out
  }

  /// Rows that fit in `capacity` lines: headings count as a line, the pantry row comes last when `showPantry`, and
  /// "+N more" takes the last line when something is cut. Ticked lines are the first to go.
  func rows(capacity: Int, showPantry: Bool = true) -> [ShoppingRow] {
    let pantryRow: ShoppingRow? = showPantry && !pantry.isEmpty ? .pantry(summary: pantrySummary) : nil
    var all: [ShoppingRow] = []
    for g in groups {
      if let t = g.title { all.append(.header(id: g.id, title: t)) }
      all.append(contentsOf: g.items.map(ShoppingRow.item))
    }
    let reserved = pantryRow == nil ? 0 : 1
    if all.count + reserved <= capacity { return all + (pantryRow.map { [$0] } ?? []) }
    let room = max(capacity - reserved - 1, 0)
    var kept = Array(all.prefix(room))
    // Do not end on an orphaned heading.
    if case .header = kept.last { kept.removeLast() }
    let cut = all.dropFirst(kept.count).filter { if case .item = $0 { return true } else { return false } }.count
    kept.append(.more(cut))
    return kept + (pantryRow.map { [$0] } ?? [])
  }

  /// Ticks applied on top, for a tap that has not reached the server yet.
  func applying(_ pending: [String: Bool]) -> ShoppingList {
    guard !pending.isEmpty else { return self }
    var copy = self
    copy.items = items.map { item in
      guard let checked = pending[item.key] else { return item }
      var i = item
      i.checked = checked
      return i
    }
    return copy
  }
}
