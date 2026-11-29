import AppIntents
import SwiftUI
import WidgetKit

/// Deep link into the app's shopping tab (`src/app/(app)/(shopping)/shopping.tsx`).
private let shoppingURL = URL(string: "tavshil://shopping")!

struct ShoppingWidgetView: View {
  let entry: ShoppingEntry
  @Environment(\.widgetFamily) private var family
  @Environment(\.widgetRenderingMode) private var mode

  var body: some View {
    content
      .widgetURL(shoppingURL)
      .containerBackground(for: .widget) {
        // Tinted and lock-screen rendering supply their own background.
        if mode == .fullColor && !isAccessory { Theme.ground } else { Color.clear }
      }
  }

  private var isAccessory: Bool {
    switch family {
    case .accessoryRectangular, .accessoryCircular, .accessoryInline: return true
    default: return false
    }
  }

  @ViewBuilder private var content: some View {
    switch entry.state {
    case .signedOut:
      SignedOutView(family: family)
    case .unavailable:
      MessageView(family: family, icon: "wifi.slash", title: "Shopping list", text: "Open Tavshil to load your list")
    case .list(let list, let stale):
      switch family {
      case .accessoryInline: InlineView(list: list)
      case .accessoryCircular: CircularView(list: list)
      case .accessoryRectangular: RectangularView(list: list)
      case .systemSmall: SmallView(list: list, stale: stale)
      case .systemMedium: MediumView(list: list, stale: stale)
      default: LargeView(list: list, stale: stale)
      }
    }
  }
}

// MARK: - Home screen

private struct Header: View {
  let list: ShoppingList
  let stale: Bool
  var compact = false

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 6) {
      Image(systemName: "cart.fill")
        .font(.system(size: compact ? 12 : 13, weight: .semibold))
        .foregroundStyle(Theme.accent)
        .widgetAccentable()
      Text(list.left == 0 ? "All done" : "\(list.left) to buy")
        .font(.system(size: compact ? 14 : 16, weight: .semibold, design: .rounded))
        .foregroundStyle(Theme.ink)
        .lineLimit(1)
      Spacer(minLength: 0)
      if stale {
        Image(systemName: "icloud.slash")
          .font(.system(size: 11))
          .foregroundStyle(Theme.muted)
      }
    }
  }
}

private struct ItemRow: View {
  let item: ShoppingItem
  var showNeed = true
  var size: CGFloat = 14

  var body: some View {
    Button(intent: ToggleShoppingLine(key: item.key)) {
      HStack(spacing: 7) {
        Image(systemName: item.checked ? "checkmark.circle.fill" : "circle")
          .font(.system(size: size + 2))
          .foregroundStyle(item.checked ? Theme.accent : Theme.ring)
          .widgetAccentable(item.checked)
        Text(item.name)
          .font(.system(size: size, weight: .medium))
          .foregroundStyle(item.checked ? Theme.muted : Theme.ink)
          .strikethrough(item.checked, color: Theme.muted)
          .lineLimit(1)
        if showNeed && !item.need.isEmpty && !item.checked {
          Spacer(minLength: 4)
          Text(item.need)
            .font(.system(size: size - 2))
            .foregroundStyle(Theme.muted)
            .lineLimit(1)
        } else {
          Spacer(minLength: 0)
        }
      }
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
  }
}

private struct RowsView: View {
  let rows: [ShoppingRow]
  var showNeed = true
  var size: CGFloat = 14

  var body: some View {
    VStack(alignment: .leading, spacing: 5) {
      ForEach(rows) { row in
        switch row {
        case .header(_, let title):
          Text(title.uppercased())
            .font(.system(size: 10, weight: .semibold))
            .tracking(0.6)
            .foregroundStyle(Theme.muted)
            .padding(.top, 3)
        case .item(let item):
          ItemRow(item: item, showNeed: showNeed, size: size)
        case .pantry(let summary):
          VStack(alignment: .leading, spacing: 1) {
            Text("Probably in the pantry")
              .font(.system(size: 10, weight: .semibold))
              .foregroundStyle(Theme.muted)
            Text(summary)
              .font(.system(size: 11))
              .foregroundStyle(Theme.muted)
              .lineLimit(1)
          }
          .padding(.top, 3)
        case .more(let n):
          Text("+\(n) more")
            .font(.system(size: 11, weight: .medium))
            .foregroundStyle(Theme.accent)
        }
      }
    }
  }
}

private struct SmallView: View {
  let list: ShoppingList
  let stale: Bool
  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      Header(list: list, stale: stale, compact: true)
      // No headings or pantry row at this size: just the next things to buy.
      RowsView(rows: list.rows(capacity: 4, showPantry: false).filter(\.isNotHeader), showNeed: false, size: 13)
      Spacer(minLength: 0)
    }
    .padding(.vertical, 2)
  }
}

private struct MediumView: View {
  let list: ShoppingList
  let stale: Bool
  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      Header(list: list, stale: stale)
      let rows = list.rows(capacity: 8, showPantry: false).filter(\.isNotHeader)
      let half = (rows.count + 1) / 2
      HStack(alignment: .top, spacing: 16) {
        RowsView(rows: Array(rows.prefix(half)), showNeed: false)
        RowsView(rows: Array(rows.dropFirst(half)), showNeed: false)
      }
      Spacer(minLength: 0)
    }
  }
}

private struct LargeView: View {
  let list: ShoppingList
  let stale: Bool
  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      Header(list: list, stale: stale)
      RowsView(rows: list.rows(capacity: 12))
      Spacer(minLength: 0)
    }
  }
}

private extension ShoppingRow {
  var isNotHeader: Bool {
    if case .header = self { return false }
    return true
  }
}

// MARK: - Lock screen

private struct RectangularView: View {
  let list: ShoppingList
  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      Label(list.left == 0 ? "All done" : "\(list.left) to buy", systemImage: "cart")
        .font(.headline)
        .widgetAccentable()
      ForEach(list.nextToBuy(2)) { item in
        Text(item.name).font(.caption).lineLimit(1)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

private struct CircularView: View {
  let list: ShoppingList
  var body: some View {
    ZStack {
      AccessoryWidgetBackground()
      VStack(spacing: 0) {
        Image(systemName: "cart").font(.system(size: 13)).widgetAccentable()
        Text("\(list.left)").font(.system(size: 20, weight: .semibold, design: .rounded))
      }
    }
  }
}

private struct InlineView: View {
  let list: ShoppingList
  var body: some View {
    Label(list.left == 0 ? "Shopping done" : "\(list.left) to buy", systemImage: "cart")
  }
}

// MARK: - Not signed in / nothing yet

private struct SignedOutView: View {
  let family: WidgetFamily
  var body: some View {
    MessageView(family: family, icon: "person.crop.circle", title: "Shopping list", text: "Open Tavshil to sign in")
  }
}

private struct MessageView: View {
  let family: WidgetFamily
  let icon: String
  let title: String
  let text: String

  var body: some View {
    switch family {
    case .accessoryInline:
      Label(text, systemImage: "cart")
    case .accessoryCircular:
      ZStack {
        AccessoryWidgetBackground()
        Image(systemName: icon).font(.system(size: 18)).widgetAccentable()
      }
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 1) {
        Label(title, systemImage: "cart").font(.headline).widgetAccentable()
        Text(text).font(.caption).lineLimit(2)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    default:
      VStack(alignment: .leading, spacing: 6) {
        Image(systemName: icon)
          .font(.system(size: 22))
          .foregroundStyle(Theme.accent)
          .widgetAccentable()
        Text(title).font(.system(size: 15, weight: .semibold, design: .rounded)).foregroundStyle(Theme.ink)
        Text(text).font(.system(size: 13)).foregroundStyle(Theme.muted)
        Spacer(minLength: 0)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}
