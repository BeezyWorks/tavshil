import SwiftUI

/// Tavshil's palette for the Watch and its complications, which are always dark (src/theme/tokens.ts; the same
/// values as the dark side of `targets/shopping-widget/Theme.swift`). SwiftUI only, so it builds for every target.
enum WatchTheme {
  static let accent = Color(red: 0x7F / 255, green: 0xC2 / 255, blue: 0x9E / 255)
  static let accentSoft = Color(red: 0x1C / 255, green: 0x2B / 255, blue: 0x23 / 255)
  static let ground = Color(red: 0x15 / 255, green: 0x18 / 255, blue: 0x16 / 255)
  static let ink = Color(red: 0xF4 / 255, green: 0xF2 / 255, blue: 0xEA / 255)
  static let muted = Color(red: 0xA9 / 255, green: 0xAF / 255, blue: 0xA5 / 255)
  static let ring = Color(red: 0x4A / 255, green: 0x52 / 255, blue: 0x4B / 255)

  /// SF Rounded display type, like the rest of the Watch UI.
  static func display(_ style: Font.TextStyle, weight: Font.Weight = .semibold) -> Font {
    .system(style, design: .rounded).weight(weight)
  }
}
