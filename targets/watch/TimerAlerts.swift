import Foundation
import UserNotifications

/// A local notification on the Watch when a running timer reaches its end, so it rings even when the Watch app is
/// closed. Not for one the Sync Timers app rings (`quiet`). Identifier = timer id, so pausing, adding a minute or clearing replaces or removes it. The phone keeps its
/// own notification and in-app alarm.
enum TimerAlerts {
  static let category = "tavshil.timer"

  /// Asked for the first time a timer is running, not at launch: nothing to alert about before that.
  private static func requestAuthorization() {
    UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
  }

  /// Make the pending notifications match `timers`.
  static func sync(_ timers: [WatchTimer]) {
    let center = UNUserNotificationCenter.current()
    let now = Date()
    let upcoming = timers.filter { $0.status == "running" && !$0.quiet && ($0.endDate.map { $0 > now } ?? false) }
    let keep = Set(upcoming.map(\.id))
    if !upcoming.isEmpty { requestAuthorization() }
    center.getPendingNotificationRequests { pending in
      let stale = pending.filter { $0.content.categoryIdentifier == category && !keep.contains($0.identifier) }
      if !stale.isEmpty { center.removePendingNotificationRequests(withIdentifiers: stale.map(\.identifier)) }
      for t in upcoming {
        guard let end = t.endDate else { continue }
        let content = UNMutableNotificationContent()
        content.title = t.label.isEmpty ? "Timer done" : "\(t.label) is done"
        content.body = t.recipeTitle
        content.sound = .default
        content.categoryIdentifier = category
        content.interruptionLevel = .timeSensitive
        let trigger = UNTimeIntervalNotificationTrigger(
          timeInterval: max(end.timeIntervalSince(now), 1), repeats: false)
        center.add(UNNotificationRequest(identifier: t.id, content: content, trigger: trigger))
      }
    }
  }

  static func clearAll() {
    let center = UNUserNotificationCenter.current()
    center.getPendingNotificationRequests { pending in
      let ids = pending.filter { $0.content.categoryIdentifier == category }.map(\.identifier)
      center.removePendingNotificationRequests(withIdentifiers: ids)
    }
  }
}

/// Shows a timer notification as a banner when the Watch app is open.
final class AlertDelegate: NSObject, UNUserNotificationCenterDelegate {
  func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification
  ) async -> UNNotificationPresentationOptions {
    [.banner, .sound]
  }
}
