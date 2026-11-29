/**
 * The native shopping-list widget (WidgetKit kind `TavshilShopping`): home screen small / medium / large and the lock
 * screen. Ticking a line runs an App Intent in the widget process that PATCHes the server with the device API key.
 * Its sources are this folder plus `targets/_shared` (TavshilKit). See docs/apple-devices.md.
 */
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: 'widget',
  name: 'TavshilShopping',
  displayName: 'Shopping list',
  // `.shopping` is appended to the app's bundle id: com.beezyworks.tavshil.shopping
  bundleIdentifier: '.shopping',
  // Interactive widgets (Button(intent:)) need iOS 17.
  deploymentTarget: '17.0',
  frameworks: ['SwiftUI', 'WidgetKit', 'AppIntents'],
  colors: {
    // The Tavshil green (src/theme/tokens.ts `accent`), lighter on dark like the existing widget.
    $accent: { light: '#2E6A4E', dark: '#7FC29E' },
    // The page colour (`ground`) and the cook-mode dark (`cookBg`).
    $widgetBackground: { light: '#F7F4ED', dark: '#151816' },
  },
  entitlements: {
    // The cached list and pending ticks; the same group as the app and the expo-widgets extension.
    'com.apple.security.application-groups': ['group.com.beezyworks.tavshil'],
    // The device API key, shared with the app. Written by modules/tavshil-devices.
    'keychain-access-groups': ['$(AppIdentifierPrefix)com.beezyworks.tavshil.shared'],
  },
})
