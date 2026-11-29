import Foundation
import WatchConnectivity

/// The phone's end of WatchConnectivity (contract: docs/apple-devices.md).
///
/// - `activate()` runs at app launch (`TavshilDevicesAppDelegate`), so messages from the Watch are not missed.
/// - The application context is one merged dictionary: `update(json:)` overlays the keys it is given (a null value
///   removes the key, since a property list has no null). The Watch treats a missing key as null.
/// - Commands from the Watch go to `onCommand` (set by the module while JS is listening); with nobody listening the
///   Watch gets `{ ok: false }`, so its buttons can say the phone is not ready.
final class WatchBridge: NSObject, WCSessionDelegate {
  static let shared = WatchBridge()

  /// Called with the JSON text of each message from the Watch.
  var onCommand: ((String) -> Void)?
  /// Called when pairing or reachability changes.
  var onState: (() -> Void)?

  private var context: [String: Any] = [:]
  private var session: WCSession? { WCSession.isSupported() ? WCSession.default : nil }

  func activate() {
    guard let session else { return }
    session.delegate = self
    session.activate()
  }

  var isPaired: Bool { session?.isPaired ?? false }
  var isReachable: Bool { session?.isReachable ?? false }
  var isAppInstalled: Bool { session?.isWatchAppInstalled ?? false }

  /// Merge `json` (an object) into the application context and send it. False when there is no Watch to send to.
  @discardableResult
  func update(json: String) -> Bool {
    guard let object = Self.parse(json) else { return false }
    for (k, v) in object {
      if v is NSNull { context.removeValue(forKey: k) } else { context[k] = v }
    }
    return push()
  }

  /// Live message, for timer changes that should show at once. Only when the Watch app is reachable.
  @discardableResult
  func send(json: String) -> Bool {
    guard let session, session.activationState == .activated, session.isReachable,
      let object = Self.parse(json)
    else { return false }
    session.sendMessage(object, replyHandler: nil, errorHandler: { _ in })
    return true
  }

  private func push() -> Bool {
    guard let session, session.activationState == .activated, session.isPaired, session.isWatchAppInstalled
    else { return false }
    do {
      try session.updateApplicationContext(context)
      return true
    } catch {
      return false
    }
  }

  private static func parse(_ json: String) -> [String: Any]? {
    guard let data = json.data(using: .utf8),
      let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
    else { return nil }
    return object
  }

  private static func text(_ message: [String: Any]) -> String? {
    guard JSONSerialization.isValidJSONObject(message),
      let data = try? JSONSerialization.data(withJSONObject: message)
    else { return nil }
    return String(data: data, encoding: .utf8)
  }

  // MARK: WCSessionDelegate

  func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
    // Whatever was merged before the session came up goes out now.
    if state == .activated, !context.isEmpty { _ = push() }
    onState?()
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  func sessionDidDeactivate(_ session: WCSession) {
    // After switching to another paired Watch.
    session.activate()
  }

  func sessionReachabilityDidChange(_ session: WCSession) { onState?() }
  func sessionWatchStateDidChange(_ session: WCSession) {
    if session.isWatchAppInstalled, !context.isEmpty { _ = push() }
    onState?()
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    if let text = Self.text(message) { onCommand?(text) }
  }

  func session(
    _ session: WCSession, didReceiveMessage message: [String: Any],
    replyHandler: @escaping ([String: Any]) -> Void
  ) {
    guard let text = Self.text(message), let onCommand else {
      replyHandler(["ok": false])
      return
    }
    onCommand(text)
    replyHandler(["ok": true])
  }
}
