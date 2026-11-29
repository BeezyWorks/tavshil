import SwiftUI

struct UpNextView: View {
  @EnvironmentObject var store: WatchStore

  var body: some View {
    NavigationStack {
      ScrollView {
        if let next = store.upNext {
          VStack(alignment: .leading, spacing: 4) {
            Text(next.kicker)
              .font(WatchTheme.display(.caption2))
              .foregroundStyle(WatchTheme.accent)
            Text(next.title)
              .font(WatchTheme.display(.title3, weight: .bold))
              .foregroundStyle(WatchTheme.ink)
            if !next.sub.isEmpty {
              Text(next.sub).font(.footnote).foregroundStyle(WatchTheme.muted)
            }
            if next.cookUrl != nil {
              Label("Cook on your iPhone", systemImage: "iphone.gen3")
                .font(.caption2)
                .foregroundStyle(WatchTheme.muted)
                .padding(.top, 6)
            }
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        } else {
          VStack(spacing: 6) {
            Image(systemName: "fork.knife").font(.title2).foregroundStyle(WatchTheme.accent)
            Text("Nothing planned").font(WatchTheme.display(.footnote)).foregroundStyle(WatchTheme.muted)
          }
          .frame(maxWidth: .infinity)
          .padding(.top, 20)
        }
      }
      .navigationTitle("Up next")
      .navigationBarTitleDisplayMode(.inline)
    }
  }
}
