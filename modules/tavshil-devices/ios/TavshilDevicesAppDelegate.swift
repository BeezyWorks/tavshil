import ExpoModulesCore

/// Brings WatchConnectivity up at launch, before any JS runs.
public class TavshilDevicesAppDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    WatchBridge.shared.activate()
    return true
  }
}
