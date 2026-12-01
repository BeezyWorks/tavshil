import SwiftUI
import WidgetKit

private let todoURL = URL(string: "tavshil://?show=todo")!

/// "4:30" / "4:30 pm" from minutes past midnight.
private func clock(_ minutes: Int, suffix: Bool) -> String {
  let m = ((minutes % 1440) + 1440) % 1440
  let h = m / 60 % 12 == 0 ? 12 : m / 60 % 12
  let text = String(format: "%d:%02d", h, m % 60)
  return suffix ? text + (m < 720 ? " am" : " pm") : text
}

private extension UpNextMeal {
  var kicker: String {
    let when = time.map { clock($0, suffix: false) } ?? timeText ?? ""
    return [label ?? "Cooking next", when].filter { !$0.isEmpty }.joined(separator: " · ")
  }

  var headline: String { mainDish?.title ?? title }

  var sub: String {
    var parts: [String] = []
    if let start = startAt, !start.isEmpty { parts.append("Start at \(start)") }
    if let n = people, n > 0 { parts.append(n == 1 ? "1 person" : "\(n) people") }
    return parts.joined(separator: " · ")
  }

  var cookURL: URL? { mainDish?.versionId.flatMap { URL(string: "tavshil://cook/\($0)") } }
  var planURL: URL { URL(string: "tavshil://?show=todo&meal=\(id)") ?? todoURL }
}

struct PlanWidgetView: View {
  let entry: PlanEntry
  @Environment(\.widgetFamily) private var family
  @Environment(\.widgetRenderingMode) private var mode

  var body: some View {
    content
      .containerBackground(for: .widget) {
        if mode == .fullColor { Theme.ground } else { Color.clear }
      }
  }

  @ViewBuilder private var content: some View {
    switch entry.state {
    case .signedOut:
      Message(icon: "person.crop.circle", text: "Open Tavshil to sign in").widgetURL(todoURL)
    case .unavailable:
      Message(icon: "wifi.slash", text: "Open Tavshil to load your plan").widgetURL(todoURL)
    case .plan(let plan, let stale):
      switch family {
      case .systemSmall: SmallPlan(plan: plan)
      case .systemMedium: WidePlan(plan: plan, rows: 2, big: false, stale: stale)
      default: WidePlan(plan: plan, rows: 5, big: true, stale: stale)
      }
    }
  }
}

private struct Message: View {
  let icon: String
  let text: String
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      Image(systemName: icon).font(.system(size: 22)).foregroundStyle(Theme.accent).widgetAccentable()
      Text("Tavshil").font(.system(size: 15, weight: .semibold, design: .rounded)).foregroundStyle(Theme.ink)
      Text(text).font(.system(size: 12)).foregroundStyle(Theme.muted)
      Spacer(minLength: 0)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

/// The card: what you cook next. `compact` is the small widget (no Cook button; the whole widget opens cooking mode).
private struct NextCard: View {
  let meal: UpNextMeal?
  var compact = false
  var stale = false

  var body: some View {
    let card = HStack(alignment: .center, spacing: 10) {
      VStack(alignment: .leading, spacing: 2) {
        HStack(spacing: 5) {
          Text(meal?.kicker ?? "Cooking next")
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(Theme.accent)
            .widgetAccentable()
            .lineLimit(1)
          if stale {
            Image(systemName: "icloud.slash").font(.system(size: 10)).foregroundStyle(Theme.muted)
          }
        }
        Text(meal?.headline ?? "Nothing planned")
          .font(.system(size: compact ? 17 : 19, weight: .bold, design: .rounded))
          .foregroundStyle(Theme.ink)
          .lineLimit(compact ? 3 : 2)
        if let sub = meal?.sub, !sub.isEmpty {
          Text(sub).font(.system(size: 12)).foregroundStyle(Theme.muted).lineLimit(1)
        }
      }
      Spacer(minLength: 0)
      if !compact, let url = meal?.cookURL {
        Link(destination: url) {
          HStack(spacing: 5) {
            Image(systemName: "play.fill").font(.system(size: 11))
            Text("Cook").font(.system(size: 15, weight: .semibold))
          }
          .foregroundStyle(Theme.ground)
          .padding(.horizontal, 14)
          .padding(.vertical, 9)
          .background(Capsule().fill(Theme.accent))
        }
      }
    }
    .padding(.horizontal, 12)
    .padding(.vertical, 10)
    .background(RoundedRectangle(cornerRadius: 14).fill(Theme.accentSoft))

    if !compact, let meal { Link(destination: meal.planURL) { card } } else { card }
  }
}

private struct SmallPlan: View {
  let plan: UpNext
  var body: some View {
    let prep = plan.prep
    VStack(alignment: .leading, spacing: 8) {
      NextCard(meal: plan.meal, compact: true)
      Spacer(minLength: 0)
      Text(
        prep == nil || prep!.tasks.isEmpty ? "No prep today" : (prep!.left > 0 ? "\(prep!.left) prep left today" : "Prep done")
      )
      .font(.system(size: 12, weight: .semibold))
      .foregroundStyle(Theme.muted)
    }
    .widgetURL(plan.meal?.cookURL ?? todoURL)
  }
}

private struct WidePlan: View {
  let plan: UpNext
  let rows: Int
  let big: Bool
  let stale: Bool

  var body: some View {
    let tasks = plan.prep?.tasks ?? []
    let left = plan.prep?.left ?? 0
    let shown = Array(tasks.prefix(rows))
    let more = tasks.count - shown.count
    VStack(alignment: .leading, spacing: big ? 14 : 10) {
      NextCard(meal: plan.meal, stale: stale)
      VStack(alignment: .leading, spacing: big ? 7 : 6) {
        HStack {
          Text(left > 0 ? "PREP TODAY · \(left) LEFT" : "PREP TODAY")
            .font(.system(size: 12, weight: .bold))
            .foregroundStyle(Theme.muted)
          Spacer()
          if more > 0 { Text("+\(more) more").font(.system(size: 12)).foregroundStyle(Theme.muted) }
        }
        if tasks.isEmpty {
          Text("Nothing to prep today").font(.system(size: 13)).foregroundStyle(Theme.muted)
        } else if left == 0 && !big {
          Text("All done for today").font(.system(size: 13)).foregroundStyle(Theme.muted)
        } else {
          ForEach(shown) { TaskRow(task: $0, big: big) }
        }
      }
      Spacer(minLength: 0)
    }
    .widgetURL(todoURL)
  }
}

private struct TaskRow: View {
  let task: UpNextPrepTask
  let big: Bool

  var body: some View {
    HStack(spacing: 8) {
      Image(systemName: task.done ? "checkmark.circle.fill" : "circle")
        .font(.system(size: 16))
        .foregroundStyle(task.done ? Theme.accent : Theme.ring)
        .widgetAccentable(task.done)
      Text(clock(task.start, suffix: true))
        .font(.system(size: 13, weight: task.done ? .regular : .semibold).monospacedDigit())
        .foregroundStyle(task.done ? Theme.muted : Theme.accent)
        .frame(width: 66, alignment: .leading)
      VStack(alignment: .leading, spacing: 0) {
        Text(task.text)
          .font(.system(size: 14, weight: task.done ? .regular : .medium))
          .foregroundStyle(task.done ? Theme.muted : Theme.ink)
          .strikethrough(task.done, color: Theme.muted)
          .lineLimit(1)
        if big && !task.sub.isEmpty {
          Text(task.sub).font(.system(size: 11)).foregroundStyle(Theme.muted).lineLimit(1)
        }
      }
      Spacer(minLength: 4)
      if !task.done, let v = task.versionId, let url = URL(string: "tavshil://cook/\(v)") {
        Link(destination: url) {
          Image(systemName: "play.circle.fill").font(.system(size: 20)).foregroundStyle(Theme.accent)
        }
      }
    }
  }
}
