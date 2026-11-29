import Foundation
import WatchConnectivity

/// The Watch's end of WatchConnectivity (contract: docs/apple-devices.md). The phone's application context carries
/// credentials, up next and timers; live messages carry timer changes at once. Commands go back with `sendMessage`.
final class PhoneLink: NSObject, WCSessionDelegate {
  /// Full application context, or a partial live message (JSON data, so it can cross threads).
  var onContext: ((Data, _ isFull: Bool) -> Void)?
  var onReachability: ((Bool) -> Void)?

  private var session: WCSession? { WCSession.isSupported() ? WCSession.default : nil }

  func activate() {
    guard let session else { return }
    session.delegate = self
    session.activate()
  }

  var isReachable: Bool { session?.isReachable ?? false }

  /// `{ timer: { action, id } }` to the phone. `completion(true)` when the phone took it.
  func sendTimer(action: String, id: String?, completion: @escaping (Bool) -> Void) {
    guard let session, session.isReachable else { return completion(false) }
    var timer: [String: Any] = ["action": action]
    if let id { timer["id"] = id }
    session.sendMessage(
      ["timer": timer],
      replyHandler: { reply in completion((reply["ok"] as? Bool) ?? true) },
      errorHandler: { _ in completion(false) })
  }

  private func deliver(_ dict: [String: Any], full: Bool) {
    guard JSONSerialization.isValidJSONObject(dict),
      let data = try? JSONSerialization.data(withJSONObject: dict)
    else { return }
    onContext?(data, full)
  }

  // MARK: WCSessionDelegate

  func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
    if state == .activated {
      // The last context the phone sent, even if it was sent while this app was not running.
      deliver(session.receivedApplicationContext, full: true)
    }
    onReachability?(session.isReachable)
  }

  func sessionReachabilityDidChange(_ session: WCSession) { onReachability?(session.isReachable) }

  func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
    deliver(applicationContext, full: true)
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    deliver(message, full: false)
  }

  func session(
    _ session: WCSession, didReceiveMessage message: [String: Any],
    replyHandler: @escaping ([String: Any]) -> Void
  ) {
    deliver(message, full: false)
    replyHandler(["ok": true])
  }
}
