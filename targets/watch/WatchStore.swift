import SwiftUI
import UserNotifications
import WatchKit
import WidgetKit

enum Page: String, Hashable { case shopping, upNext, timers }

/// Everything the Watch app shows, and where it comes from:
/// - credentials, timers and a fallback "up next" come from the phone (`PhoneLink`);
/// - the shopping list and fresh "up next" come from the API with those credentials;
/// - what it saves (list, up next) lands in the Watch app group, where the complications read it.
@MainActor
final class WatchStore: ObservableObject {
  @Published private(set) var signedIn = false
  @Published private(set) var list: ShoppingList?
  @Published private(set) var upNext: UpNextInfo?
  @Published private(set) var timers: [WatchTimer] = []
  @Published private(set) var reachable = false
  @Published private(set) var refreshing = false
  @Published private(set) var offline = false
  /// The screens pushed on the home screen's stack; empty is the home screen.
  @Published var path: [Page] = []
  var isActive = true

  private let link = PhoneLink()
  private let alerts = AlertDelegate()
  private var serverList: ShoppingList?
  private var phoneUpNext: UpNextInfo?
  private var apiUpNext: UpNextInfo?
  private var apiUpNextLoaded = false
  private var pushing = false
  private var ringTask: Task<Void, Never>?
  private var buzzed: Set<String> = []
  private let fixtures: Bool

  init(fixtures: Bool = false) {
    self.fixtures = fixtures
    #if DEBUG
      if fixtures {
        loadFixtures()
        return
      }
    #endif
    signedIn = CredentialStore.load() != nil
    serverList = ShoppingCache.load()
    rebuildList()
    upNext = UpNextCache.load()

    UNUserNotificationCenter.current().delegate = alerts
    link.onContext = { [weak self] data, full in
      Task { @MainActor in self?.apply(data, full: full) }
    }
    link.onReachability = { [weak self] reachable in
      Task { @MainActor in self?.reachable = reachable }
    }
    link.activate()
  }

  // MARK: Phone

  private func apply(_ data: Data, full: Bool) {
    guard let ctx = try? JSONDecoder().decode(PhoneContext.self, from: data) else { return }
    if full && !ctx.hasAnything { return }

    if ctx.hasCredentials || full {
      if let creds = ctx.credentials {
        if CredentialStore.load() != creds { CredentialStore.save(creds) }
        if !signedIn {
          signedIn = true
          Task { await refresh() }
        }
      } else if full, signedIn {
        // The phone signed out (its key was revoked): forget everything.
        CredentialStore.clear()
        ShoppingCache.clear()
        serverList = nil
        apiUpNext = nil
        apiUpNextLoaded = false
        signedIn = false
        rebuildList()
        publishUpNext()
        WidgetCenter.shared.reloadAllTimelines()
      }
    }
    if ctx.hasUpNext || full {
      phoneUpNext = ctx.upNext
      publishUpNext()
    }
    if ctx.hasTimers || full {
      setTimers(ctx.timers ?? [])
    }
    reachable = link.isReachable
  }

  private func setTimers(_ new: [WatchTimer]) {
    let hadLive = timers.contains(where: \.isLive)
    timers = new
    TimerAlerts.sync(new)
    scheduleRing()
    if !hadLive, new.contains(where: \.isLive) { showTimers() }
    // A timer that is up now and has not buzzed yet.
    let ringingNow = new.filter { $0.isRinging(at: Date()) }
    buzzed.formIntersection(Set(ringingNow.map(\.id)))
    if isActive, ringingNow.contains(where: { !buzzed.contains($0.id) }) {
      buzzed.formUnion(ringingNow.map(\.id))
      WKInterfaceDevice.current().play(.notification)
    }
  }

  /// Wake at the soonest end of a running timer: buzz and show the Timers page if the app is in the foreground.
  private func scheduleRing() {
    ringTask?.cancel()
    let now = Date()
    guard let next = timers.filter({ $0.status == "running" }).compactMap(\.endDate).filter({ $0 > now }).min()
    else { return }
    ringTask = Task { [weak self] in
      try? await Task.sleep(nanoseconds: UInt64(max(next.timeIntervalSinceNow, 0) * 1_000_000_000))
      guard !Task.isCancelled, let self else { return }
      self.rangNow()
    }
  }

  private func rangNow() {
    let ringing = timers.filter { $0.isRinging(at: Date()) }
    guard !ringing.isEmpty else { return }
    objectWillChange.send()
    if isActive {
      showTimers()
      let fresh = ringing.filter { !buzzed.contains($0.id) }
      if !fresh.isEmpty {
        buzzed.formUnion(fresh.map(\.id))
        WKInterfaceDevice.current().play(.notification)
      }
    }
    scheduleRing()
  }

  /// Bring up the Timers screen unless it is already on top.
  private func showTimers() {
    if path.last != .timers { path = [.timers] }
  }

  /// `pause` | `resume` | `addMinute` | `silence` | `clear`
  func command(_ action: String, id: String?) {
    #if DEBUG
      if fixtures { return }
    #endif
    link.sendTimer(action: action, id: id) { _ in }
  }

  var activeTimers: Bool { timers.contains(where: \.isLive) }

  // MARK: API

  func refresh() async {
    #if DEBUG
      if fixtures { return }
    #endif
    guard let api = TavshilAPI.current() else {
      signedIn = false
      return
    }
    signedIn = true
    refreshing = true
    defer { refreshing = false }
    do {
      serverList = try await ShoppingSync.sync(api: api)
      rebuildList()
      offline = false
      do {
        let next = try await api.upNext()
        apiUpNext = next.meal.map { UpNextInfo(meal: $0) }
        apiUpNextLoaded = true
        publishUpNext()
      } catch let e as TavshilAPIError where e == .signedOut {
        throw e
      } catch {}
    } catch let e as TavshilAPIError {
      handle(e)
    } catch {}
    WidgetCenter.shared.reloadAllTimelines()
  }

  private func handle(_ error: TavshilAPIError) {
    switch error {
    case .signedOut:
      serverList = nil
      apiUpNext = nil
      apiUpNextLoaded = false
      signedIn = false
      rebuildList()
      publishUpNext()
    case .offline: offline = true
    default: break
    }
  }

  /// Tick or untick a line: shows at once, then goes to the server (kept pending when offline).
  func toggle(_ key: String) {
    WKInterfaceDevice.current().play(.click)
    #if DEBUG
      if fixtures {
        if var l = serverList, let i = l.items.firstIndex(where: { $0.key == key }) {
          l.items[i].checked.toggle()
          serverList = l
          rebuildList()
        }
        return
      }
    #endif
    guard ShoppingSync.flip(key: key) != nil else { return }
    rebuildList()
    WidgetCenter.shared.reloadAllTimelines()
    Task { await pushPending() }
  }

  private func pushPending() async {
    guard !pushing, let api = TavshilAPI.current() else { return }
    pushing = true
    defer { pushing = false }
    while !ShoppingCache.pending.isEmpty {
      do {
        serverList = try await ShoppingSync.sync(api: api)
        offline = false
        rebuildList()
      } catch let e as TavshilAPIError {
        handle(e)
        return
      } catch {
        return
      }
    }
    WidgetCenter.shared.reloadAllTimelines()
  }

  private func rebuildList() {
    list = serverList.map { $0.applying(ShoppingCache.pending) }
  }

  private func publishUpNext() {
    let shown = apiUpNextLoaded ? apiUpNext : (phoneUpNext ?? UpNextCache.load())
    upNext = shown
    UpNextCache.save(shown)
    WidgetCenter.shared.reloadAllTimelines()
  }

  // MARK: Deep links and fixtures

  func open(_ url: URL) {
    switch url.host ?? url.path.replacingOccurrences(of: "/", with: "") {
    case "shopping": path = [.shopping]
    case "up-next", "upnext": path = [.upNext]
    case "timers": path = [.timers]
    default: break
    }
  }

  #if DEBUG
    /// `-fixtures` launch argument: sample data, no keychain, no network, no phone. `-page home|shopping|upnext|timers`,
    /// `-signedout` for the signed-out state.
    private func loadFixtures() {
      let args = ProcessInfo.processInfo.arguments
      if args.contains("-signedout") { return }
      signedIn = true
      reachable = !args.contains("-unreachable")
      serverList = Fixtures.list
      list = serverList
      upNext = Fixtures.upNext
      timers = Fixtures.timers()
      if let i = args.firstIndex(of: "-page"), i + 1 < args.count {
        switch args[i + 1] {
        case "upnext": path = [.upNext]
        case "timers": path = [.timers]
        case "shopping": path = [.shopping]
        default: path = []
        }
      }
    }
  #endif
}
