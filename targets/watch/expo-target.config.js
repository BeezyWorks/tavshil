/**
 * The Apple Watch app: a standalone SwiftUI app (watchOS 10+) with Shopping, Up next and Timers. It calls the REST API
 * itself with the key the phone sends over WatchConnectivity. See docs/apple-devices.md.
 * Its sources are this folder plus `targets/_shared` (TavshilKit).
 */
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: 'watch',
  name: 'TavshilWatch',
  displayName: 'Tavshil',
  // com.beezyworks.tavshil.watchkitapp (a Watch app's id must start with the iOS app's id).
  bundleIdentifier: '.watchkitapp',
  deploymentTarget: '10.0',
  icon: '../../assets/brand/icon.png',
  frameworks: ['SwiftUI', 'WatchConnectivity', 'WatchKit', 'UserNotifications', 'WidgetKit'],
  colors: {
    $accent: { light: '#7FC29E', dark: '#7FC29E' },
  },
  entitlements: {
    // The cached list and up next that the complications read.
    'com.apple.security.application-groups': ['group.com.beezyworks.tavshil'],
    // The device API key, shared with the complications (the Watch has its own keychain).
    'keychain-access-groups': ['$(AppIdentifierPrefix)com.beezyworks.tavshil.watch.shared'],
    // No time-sensitive entitlement: Apple's API can't enable it on a bundle id, so EAS can't make the profile with
    // the App Store Connect key. Timer alerts ask for .timeSensitive anyway and fall back to an ordinary alert.
  },
})
