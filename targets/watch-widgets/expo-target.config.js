/**
 * Apple Watch complications (WidgetKit, watchOS 10+): accessoryCircular / Rectangular / Inline / Corner, also in the
 * Smart Stack. They read what the Watch app last saved in the Watch app group and refresh from the API with the key in
 * the shared Watch keychain. See docs/apple-devices.md.
 */
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: 'watch-widget',
  name: 'TavshilWatchComplications',
  displayName: 'Tavshil',
  bundleIdentifier: '.watchkitapp.complications',
  deploymentTarget: '10.0',
  frameworks: ['SwiftUI', 'WidgetKit'],
  colors: {
    $accent: { light: '#7FC29E', dark: '#7FC29E' },
    $widgetBackground: { light: '#151816', dark: '#151816' },
  },
  entitlements: {
    'com.apple.security.application-groups': ['group.com.beezyworks.tavshil.watch'],
    'keychain-access-groups': ['$(AppIdentifierPrefix)com.beezyworks.tavshil.watch.shared'],
  },
})
