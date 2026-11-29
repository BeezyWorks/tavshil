import SwiftUI

struct ShoppingView: View {
  @EnvironmentObject var store: WatchStore

  private var title: String {
    guard let list = store.list else { return "Shopping" }
    return list.left == 0 ? "Shopping" : "Shopping · \(list.left) left"
  }

  var body: some View {
    NavigationStack {
      Group {
        if let list = store.list {
          content(list)
        } else if store.refreshing {
          ProgressView()
        } else {
          VStack(spacing: 6) {
            Image(systemName: store.offline ? "wifi.slash" : "cart")
              .font(.title2)
              .foregroundStyle(WatchTheme.accent)
            Text(store.offline ? "Can’t reach Tavshil" : "No list yet")
              .font(WatchTheme.display(.footnote))
              .foregroundStyle(WatchTheme.muted)
          }
        }
      }
      .navigationTitle(title)
      .navigationBarTitleDisplayMode(.inline)
    }
    .task { await store.refresh() }
  }

  @ViewBuilder
  private func content(_ list: ShoppingList) -> some View {
    List {
      if list.left == 0 {
        HStack(spacing: 8) {
          Image(systemName: "checkmark.circle.fill").foregroundStyle(WatchTheme.accent)
          Text("Nothing left to buy").font(WatchTheme.display(.footnote))
        }
        .listRowBackground(Color.clear)
      }
      ForEach(list.groups) { group in
        Section {
          ForEach(group.items) { item in ShoppingRowView(item: item) }
        } header: {
          if let t = group.title {
            Text(t).font(WatchTheme.display(.caption2)).foregroundStyle(WatchTheme.accent)
              .textCase(nil)
          }
        }
      }
      if !list.pantry.isEmpty {
        Text("In the pantry: \(list.pantrySummary)")
          .font(.caption2)
          .foregroundStyle(WatchTheme.muted)
          .listRowBackground(Color.clear)
      }
      if store.offline {
        Label("Offline: ticks will sync later", systemImage: "wifi.slash")
          .font(.caption2)
          .foregroundStyle(WatchTheme.muted)
          .listRowBackground(Color.clear)
      }
    }
    .listSectionSpacing(.compact)
    .refreshable { await store.refresh() }
  }
}

struct ShoppingRowView: View {
  @EnvironmentObject var store: WatchStore
  let item: ShoppingItem

  var body: some View {
    Button {
      store.toggle(item.key)
    } label: {
      HStack(spacing: 8) {
        Image(systemName: item.checked ? "checkmark.circle.fill" : "circle")
          .font(.title3)
          .foregroundStyle(item.checked ? WatchTheme.accent : WatchTheme.muted)
        Text(item.name)
          .font(WatchTheme.display(.footnote, weight: .medium))
          .strikethrough(item.checked)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
        Spacer(minLength: 0)
        if !item.need.isEmpty {
          Text(item.need).font(.caption2).foregroundStyle(WatchTheme.muted).lineLimit(1)
        }
      }
      .frame(minHeight: 40)
      .opacity(item.checked ? 0.5 : 1)
    }
    .listRowInsets(EdgeInsets(top: 1, leading: 6, bottom: 1, trailing: 6))
    .listRowBackground(RoundedRectangle(cornerRadius: 14).fill(WatchTheme.accentSoft))
    .accessibilityLabel("\(item.name), \(item.checked ? "ticked" : "not ticked")")
  }
}
