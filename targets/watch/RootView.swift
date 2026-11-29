import SwiftUI

struct RootView: View {
  @EnvironmentObject var store: WatchStore

  var body: some View {
    Group {
      if !store.signedIn && store.timers.isEmpty {
        SignedOutView()
      } else {
        NavigationStack(path: $store.path) {
          HomeView()
            .navigationDestination(for: Page.self) { page in
              switch page {
              case .shopping: ShoppingView()
              case .upNext: UpNextView()
              case .timers: TimersView()
              }
            }
        }
      }
    }
    .background(WatchTheme.ground)
  }
}

struct SignedOutView: View {
  var body: some View {
    VStack(spacing: 8) {
      Image(systemName: "iphone.gen3")
        .font(.system(size: 30))
        .foregroundStyle(WatchTheme.accent)
      Text("Open Tavshil on your iPhone to sign in")
        .font(WatchTheme.display(.footnote))
        .multilineTextAlignment(.center)
        .foregroundStyle(WatchTheme.ink)
    }
    .padding()
  }
}

/// The hub: up to three rows, each pushing its screen so the system back button works.
struct HomeView: View {
  @EnvironmentObject var store: WatchStore

  var body: some View {
    List {
      if !store.timers.isEmpty {
        NavigationLink(value: Page.timers) { TimersRow() }
          .listRowBackground(rowBackground(WatchTheme.accent.opacity(0.25)))
      }
      NavigationLink(value: Page.upNext) {
        VStack(alignment: .leading, spacing: 2) {
          Text(store.upNext?.kicker ?? "Up next")
            .font(WatchTheme.display(.caption2))
            .foregroundStyle(WatchTheme.accent)
            .lineLimit(1)
          Text(store.upNext?.title ?? "Nothing planned")
            .font(WatchTheme.display(.footnote, weight: .medium))
            .foregroundStyle(store.upNext == nil ? WatchTheme.muted : WatchTheme.ink)
            .lineLimit(2)
        }
      }
      .listRowBackground(rowBackground(WatchTheme.accentSoft))
      NavigationLink(value: Page.shopping) {
        HStack {
          Image(systemName: "cart").foregroundStyle(WatchTheme.accent)
          VStack(alignment: .leading, spacing: 0) {
            Text("Shopping").font(WatchTheme.display(.footnote, weight: .medium))
            Text(shoppingStatus).font(.caption2).foregroundStyle(WatchTheme.muted)
          }
        }
      }
      .listRowBackground(rowBackground(WatchTheme.accentSoft))
    }
    .navigationTitle("Tavshil")
  }

  private var shoppingStatus: String {
    guard let list = store.list else { return "No list yet" }
    return list.left == 0 ? "All done" : "\(list.left) left"
  }

  private func rowBackground(_ color: Color) -> some View {
    RoundedRectangle(cornerRadius: 14).fill(color)
  }
}

/// First running or ringing timer with its live countdown; "+N more" when there are others.
struct TimersRow: View {
  @EnvironmentObject var store: WatchStore

  var body: some View {
    TimelineView(.periodic(from: .now, by: 1)) { context in
      let now = context.date
      let live = store.timers.filter { $0.isLive || $0.hasRung(at: now) }
      let first = live.first ?? store.timers[0]
      VStack(alignment: .leading, spacing: 2) {
        HStack {
          Image(systemName: first.isRinging(at: now) ? "bell.fill" : "timer")
            .foregroundStyle(WatchTheme.accent)
          Text(first.label.isEmpty ? "Timer" : first.label)
            .font(WatchTheme.display(.footnote, weight: .medium))
            .lineLimit(1)
          if store.timers.count > 1 {
            Spacer(minLength: 0)
            Text("+\(store.timers.count - 1) more").font(.caption2).foregroundStyle(WatchTheme.muted)
          }
        }
        if first.isRinging(at: now) {
          Text("Time’s up").font(WatchTheme.display(.footnote, weight: .bold))
            .foregroundStyle(WatchTheme.accent)
        } else if first.status == "running", let end = first.endDate, end > now {
          Text(timerInterval: now...end, pauseTime: nil, countsDown: true, showsHours: false)
            .font(WatchTheme.display(.title3, weight: .bold).monospacedDigit())
            .foregroundStyle(WatchTheme.accent)
        } else {
          Text(first.status == "paused" ? "Paused" : "Timers")
            .font(.caption2).foregroundStyle(WatchTheme.muted)
        }
      }
    }
  }
}
