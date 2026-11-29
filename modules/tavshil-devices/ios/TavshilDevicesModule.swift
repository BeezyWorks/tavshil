import ExpoModulesCore
import WidgetKit

/// JS API of `modules/tavshil-devices` (see `index.ts`). Messages cross the bridge as JSON strings.
public class TavshilDevicesModule: Module {
  /// The WidgetKit kind of `targets/shopping-widget`.
  private static let shoppingKind = "TavshilShopping"
  private static let appGroup = "group.com.beezyworks.tavshil"

  public func definition() -> ModuleDefinition {
    Name("TavshilDevices")

    Events("onWatchCommand", "onWatchState")

    OnCreate {
      WatchBridge.shared.activate()
      WatchBridge.shared.onCommand = { [weak self] json in
        self?.sendEvent("onWatchCommand", ["json": json])
      }
      WatchBridge.shared.onState = { [weak self] in
        self?.sendEvent("onWatchState", [:])
      }
    }

    OnDestroy {
      WatchBridge.shared.onCommand = nil
      WatchBridge.shared.onState = nil
    }

    /// Credentials JSON into the shared keychain (null removes them and forgets the widget's cached list), then reload.
    Function("setCredentials") { (json: String?) -> Bool in
      let ok = KeychainWriter.write(json)
      if json == nil, let defaults = UserDefaults(suiteName: Self.appGroup) {
        for key in ["tavshil.shopping.cache", "tavshil.shopping.pending", "tavshil.shopping.touchedAt"] {
          defaults.removeObject(forKey: key)
        }
      }
      WidgetCenter.shared.reloadTimelines(ofKind: Self.shoppingKind)
      return ok
    }

    Function("reloadShoppingWidget") {
      WidgetCenter.shared.reloadTimelines(ofKind: Self.shoppingKind)
    }

    Function("updateWatchContext") { (json: String) -> Bool in
      WatchBridge.shared.update(json: json)
    }

    Function("sendWatchMessage") { (json: String) -> Bool in
      WatchBridge.shared.send(json: json)
    }

    Function("isWatchPaired") { () -> Bool in WatchBridge.shared.isPaired }
    Function("isWatchAppInstalled") { () -> Bool in WatchBridge.shared.isAppInstalled }
    Function("isWatchReachable") { () -> Bool in WatchBridge.shared.isReachable }
  }
}
