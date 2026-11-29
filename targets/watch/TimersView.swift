import SwiftUI

struct TimersView: View {
  @EnvironmentObject var store: WatchStore

  var body: some View {
    NavigationStack {
      ScrollView {
        if store.timers.isEmpty {
          VStack(spacing: 6) {
            Image(systemName: "timer").font(.title2).foregroundStyle(WatchTheme.accent)
            Text("No timers").font(WatchTheme.display(.footnote)).foregroundStyle(WatchTheme.muted)
            Text("Start one while you cook on your iPhone").font(.caption2).foregroundStyle(WatchTheme.muted)
              .multilineTextAlignment(.center)
          }
          .frame(maxWidth: .infinity)
          .padding(.top, 16)
        } else {
          VStack(spacing: 8) {
            ForEach(store.timers) { TimerCard(timer: $0) }
            if !store.reachable {
              Label("iPhone not reachable", systemImage: "iphone.slash")
                .font(.caption2)
                .foregroundStyle(WatchTheme.muted)
            }
          }
        }
      }
      .navigationTitle("Timers")
      .navigationBarTitleDisplayMode(.inline)
    }
  }
}

struct TimerCard: View {
  @EnvironmentObject var store: WatchStore
  let timer: WatchTimer

  var body: some View {
    TimelineView(.periodic(from: .now, by: 1)) { context in
      let ringing = timer.isRinging(at: context.date)
      VStack(alignment: .leading, spacing: 4) {
        Text(timer.label.isEmpty ? "Timer" : timer.label)
          .font(WatchTheme.display(.footnote))
          .foregroundStyle(WatchTheme.ink)
          .lineLimit(1)
        if !timer.recipeTitle.isEmpty {
          Text(timer.recipeTitle).font(.caption2).foregroundStyle(WatchTheme.muted).lineLimit(1)
        }
        clock(ringing: ringing, now: context.date)
        controls(ringing: ringing, done: timer.hasRung(at: context.date))
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(10)
      .background(RoundedRectangle(cornerRadius: 16).fill(ringing ? WatchTheme.accent.opacity(0.25) : WatchTheme.accentSoft))
    }
  }

  @ViewBuilder
  private func clock(ringing: Bool, now: Date) -> some View {
    if timer.status == "running", let end = timer.endDate, end > now {
      Text(timerInterval: now...end, pauseTime: nil, countsDown: true, showsHours: false)
        .font(WatchTheme.display(.title2, weight: .bold).monospacedDigit())
        .foregroundStyle(WatchTheme.accent)
    } else if timer.hasRung(at: now) {
      Label(ringing ? "Time’s up" : "Done", systemImage: ringing ? "bell.fill" : "checkmark")
        .font(WatchTheme.display(.title3, weight: .bold))
        .foregroundStyle(WatchTheme.accent)
    } else {
      Text(Self.format(timer.leftSec))
        .font(WatchTheme.display(.title2, weight: .bold).monospacedDigit())
        .foregroundStyle(WatchTheme.ink)
      Text("Paused").font(.caption2).foregroundStyle(WatchTheme.muted)
    }
  }

  @ViewBuilder
  private func controls(ringing: Bool, done: Bool) -> some View {
    HStack(spacing: 6) {
      if ringing {
        button("bell.slash.fill", "Silence") { store.command("silence", id: timer.id) }
        button("xmark", "Clear") { store.command("clear", id: timer.id) }
      } else if done {
        button("xmark", "Clear") { store.command("clear", id: timer.id) }
      } else {
        if timer.status == "paused" {
          button("play.fill", "Resume") { store.command("resume", id: timer.id) }
        } else {
          button("pause.fill", "Pause") { store.command("pause", id: timer.id) }
        }
        Button("+1m") { store.command("addMinute", id: timer.id) }
          .buttonStyle(.bordered)
          .disabled(!store.reachable)
      }
    }
    .tint(WatchTheme.accent)
  }

  private func button(_ symbol: String, _ label: String, action: @escaping () -> Void) -> some View {
    Button(action: action) { Image(systemName: symbol) }
      .buttonStyle(.bordered)
      .disabled(!store.reachable)
      .accessibilityLabel(label)
  }

  static func format(_ seconds: Double) -> String {
    let s = Int(max(seconds, 0).rounded())
    return String(format: "%d:%02d", s / 60, s % 60)
  }
}
