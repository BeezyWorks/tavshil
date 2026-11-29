import SwiftUI

@main
struct TavshilWatchApp: App {
  @StateObject private var store = WatchStore(fixtures: Self.useFixtures)
  @Environment(\.scenePhase) private var scenePhase

  private static var useFixtures: Bool {
    #if DEBUG
      return ProcessInfo.processInfo.arguments.contains("-fixtures")
    #else
      return false
    #endif
  }

  var body: some Scene {
    WindowGroup {
      RootView()
        .environmentObject(store)
        .tint(WatchTheme.accent)
        .onOpenURL { store.open($0) }
        .onChange(of: scenePhase) { _, phase in
          store.isActive = phase == .active
          if phase == .active { Task { await store.refresh() } }
        }
    }
  }
}
