import Foundation

/// One cook timer, as the phone sends it (`timers[]` of the Watch context; `src/features/devices/model.ts`
/// `WatchTimer`). The phone owns timers; the Watch shows them and sends commands back.
struct WatchTimer: Codable, Identifiable, Equatable {
  var id: String
  var label: String
  var recipeTitle: String
  /// Epoch milliseconds when it rings; nil unless running.
  var endsAt: Double?
  var leftSec: Double
  var totalSec: Double
  /// "running" | "paused" | "done" | "idle"
  var status: String
  var ringing: Bool
  /// The Sync Timers app rings this one, and iOS rings that on the Watch too: show it, don't alert.
  var quiet = false

  var endDate: Date? { endsAt.map { Date(timeIntervalSince1970: $0 / 1000) } }

  /// Running and past its end: it has rung even if the phone has not said so yet.
  func hasRung(at now: Date) -> Bool {
    if status == "done" { return true }
    guard status == "running", let end = endDate else { return false }
    return end <= now
  }

  func isRinging(at now: Date) -> Bool {
    !quiet && (ringing || (status == "running" && hasRung(at: now)))
  }

  /// Worth jumping to the Timers page for.
  var isLive: Bool { status == "running" || ringing }

  private enum Keys: String, CodingKey {
    case id, label, recipeTitle, endsAt, leftSec, totalSec, status, ringing, quiet
  }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    id = try c.decode(String.self, forKey: .id)
    label = (try? c.decode(String.self, forKey: .label)) ?? ""
    recipeTitle = (try? c.decode(String.self, forKey: .recipeTitle)) ?? ""
    endsAt = try? c.decodeIfPresent(Double.self, forKey: .endsAt)
    leftSec = (try? c.decode(Double.self, forKey: .leftSec)) ?? 0
    totalSec = (try? c.decode(Double.self, forKey: .totalSec)) ?? 0
    status = (try? c.decode(String.self, forKey: .status)) ?? "idle"
    ringing = (try? c.decode(Bool.self, forKey: .ringing)) ?? false
    quiet = (try? c.decode(Bool.self, forKey: .quiet)) ?? false
  }

  init(
    id: String, label: String, recipeTitle: String, endsAt: Double?, leftSec: Double, totalSec: Double,
    status: String, ringing: Bool
  ) {
    self.id = id
    self.label = label
    self.recipeTitle = recipeTitle
    self.endsAt = endsAt
    self.leftSec = leftSec
    self.totalSec = totalSec
    self.status = status
    self.ringing = ringing
  }
}

/// What the phone sent in the application context or a live message. A missing key stays nil; `has*` says whether it
/// was there (an application context is the whole state, so missing means "none"; a live message is a patch).
struct PhoneContext: Decodable {
  var credentials: Credentials?
  var upNext: UpNextInfo?
  var timers: [WatchTimer]?
  var hasCredentials = false
  var hasUpNext = false
  var hasTimers = false
  var hasAnything = false

  private enum Keys: String, CodingKey { case v, credentials, upNext, timers, sentAt }

  init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: Keys.self)
    hasCredentials = c.contains(.credentials)
    hasUpNext = c.contains(.upNext)
    hasTimers = c.contains(.timers)
    hasAnything = c.contains(.v) || c.contains(.sentAt) || hasCredentials || hasUpNext || hasTimers
    credentials = try? c.decodeIfPresent(Credentials.self, forKey: .credentials)
    upNext = try? c.decodeIfPresent(UpNextInfo.self, forKey: .upNext)
    // One bad timer must not hide the others.
    if hasTimers, var list = try? c.nestedUnkeyedContainer(forKey: .timers) {
      var out: [WatchTimer] = []
      while !list.isAtEnd {
        if let t = try? list.decode(WatchTimer.self) { out.append(t) } else { _ = try? list.decode(Skip.self) }
      }
      timers = out
    }
  }

  private struct Skip: Decodable {}
}
