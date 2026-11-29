import SwiftUI

struct RootView: View {
  @EnvironmentObject var store: WatchStore

  var body: some View {
    Group {
      if !store.signedIn && store.timers.isEmpty {
        SignedOutView()
      } else {
        TabView(selection: $store.page) {
          ShoppingView().tag(Page.shopping)
          UpNextView().tag(Page.upNext)
          TimersView().tag(Page.timers)
        }
        .tabViewStyle(.verticalPage)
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
