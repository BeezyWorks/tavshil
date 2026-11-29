import SwiftUI

struct ShoppingView: View {
  @EnvironmentObject var store: WatchStore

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
      .navigationTitle("Shopping")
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
      } else {
        Text(list.left == 1 ? "1 item left" : "\(list.left) items left")
          .font(WatchTheme.display(.caption2))
          .foregroundStyle(WatchTheme.muted)
          .listRowBackground(Color.clear)
      }
      ForEach(list.groups) { group in
        Section {
          ForEach(group.items) { item in ShoppingRowView(item: item) }
        } header: {
          if let t = group.title {
            Text(t).font(WatchTheme.display(.caption2)).foregroundStyle(WatchTheme.accent)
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
        VStack(alignment: .leading, spacing: 1) {
          Text(item.name)
            .font(WatchTheme.display(.footnote, weight: .medium))
            .strikethrough(item.checked)
            .lineLimit(2)
          if !item.need.isEmpty {
            Text(item.need).font(.caption2).foregroundStyle(WatchTheme.muted)
          }
        }
        Spacer(minLength: 0)
      }
      .frame(minHeight: 44)
      .opacity(item.checked ? 0.5 : 1)
    }
    .listRowBackground(RoundedRectangle(cornerRadius: 14).fill(WatchTheme.accentSoft))
    .accessibilityLabel("\(item.name), \(item.checked ? "ticked" : "not ticked")")
  }
}
