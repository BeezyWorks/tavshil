import SwiftUI
import UIKit

/// Tavshil's palette (src/theme/tokens.ts), light and dark. Full-colour widgets use these; tinted ("accented") and
/// vibrant widgets leave colour to the system and only mark what should take the tint with `.widgetAccentable()`.
enum Theme {
  static let accent = dynamic(light: 0x2E6A4E, dark: 0x7FC29E)
  static let ground = dynamic(light: 0xF7F4ED, dark: 0x151816)
  static let ink = dynamic(light: 0x1D201C, dark: 0xF4F2EA)
  static let muted = dynamic(light: 0x6B6458, dark: 0xA9AFA5)
  static let ring = dynamic(light: 0xC9C2B4, dark: 0x4A524B)
  static let accentSoft = dynamic(light: 0xE7F0EA, dark: 0x1C2B23)

  private static func dynamic(light: UInt32, dark: UInt32) -> Color {
    Color(
      UIColor { traits in
        UIColor(hex: traits.userInterfaceStyle == .dark ? dark : light)
      })
  }
}

extension UIColor {
  convenience init(hex: UInt32) {
    self.init(
      red: CGFloat((hex >> 16) & 0xFF) / 255,
      green: CGFloat((hex >> 8) & 0xFF) / 255,
      blue: CGFloat(hex & 0xFF) / 255,
      alpha: 1
    )
  }
}
