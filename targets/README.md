# Native Apple targets

Built by `@bacons/apple-targets` (plugin in `app.json`): each folder here with an `expo-target.config.js` becomes an Xcode
target when you run `npx expo prebuild --platform ios --clean`. `/ios` is generated and never committed. The contract
between these targets, the app and the Watch is `docs/apple-devices.md`.

| Folder | What |
| --- | --- |
| `_shared/` | **TavshilKit**: Swift compiled into every target here and into the app target (`Credentials` + keychain store, `TavshilAPI`, models, `ShoppingLayout`, `ShoppingCache`). Pure Foundation/Security, no UIKit, so it builds for watchOS. Files are matched by apple-targets' `_shared` rule; sub-folders are included too. |
| `shopping-widget/` | WidgetKit kind `TavshilShopping`, interactive on iOS 17 (`ToggleShoppingLine` App Intent). |
| `watch/` | The Apple Watch app (`type: 'watch'`, watchOS 10+, bundle `.watchkitapp`): `WatchStore` holds the state, `PhoneLink` is WatchConnectivity, `TimerAlerts` the local timer notifications; `ShoppingView`, `UpNextView`, `TimersView` are the screens pushed from a home list (`RootView`). Debug builds take `-fixtures` (sample data, no network), `-page home|shopping|upnext|timers` and `-signedout`. |
| `watch-widgets/` | Watch complications (`type: 'watch-widget'`, bundle `.watchkitapp.complications`, embedded in the Watch app): kinds `TavshilWatchGlance` and `TavshilWatchShopping`. |

Adding a target: a folder with `expo-target.config.js` (`type: 'watch'` / `'watch-widget'`,
`bundleIdentifier: '.watchkitapp'` etc.). It gets `_shared` for free. Things to know:

- `node_modules/@bacons/apple-targets` is patched (`patches/@bacons__apple-targets.patch`): upstream adopts any existing
  target of the same type as "the one to update", which breaks next to the `ExpoWidgetsTarget` that `expo-widgets` makes.
  The patch matches by product name only.
- The Watch app is embedded in the iOS app (`Tavshil.app/Watch/TavshilWatch.app`); its complications are embedded in the
  Watch app (`PlugIns/`). The Watch app and its complications share a keychain group (`...watch.shared`) for the key and the caches. None of the
  new targets use an app group: Apple's API can't attach one to a bundle id, so EAS can't make their profiles with the
  App Store Connect key. Keep caches in the keychain (`SharedDefaults` in `_shared/Cache.swift`). Both need the `_shared` files; `Credentials` and `WatchTheme` switch on
  `os(watchOS)`.
- The target's `entitlements` are written to `ios/.targets/<name>/` at prebuild. The phone shares the keychain item with
  the widget through `keychain-access-groups`; the Watch has its own keychain, so no group there (`CredentialStore`
  skips the access group on watchOS).
- The keychain item is written from the app by the Expo module `modules/tavshil-devices` (`KeychainWriter.swift`), whose
  service / account / group must stay in step with `_shared/Credentials.swift`.
- EAS signs each extension: the plugin adds it to `extra.eas.build.experimental.ios.appExtensions`, and EAS creates the
  bundle id and provisioning profile on the next build (see `scripts/build-local.sh`, ASC API key).

Building from the command line: use `-destination 'generic/platform=iOS Simulator'` for the `Tavshil` scheme, not
`-sdk iphonesimulator`: `-sdk` forces every target (the Watch app and complications too) onto the iOS SDK and the Watch
code fails to compile. The Watch alone: `-scheme TavshilWatch -destination 'generic/platform=watchOS Simulator'`.
