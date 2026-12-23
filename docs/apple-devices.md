# Apple devices: shopping widget and Apple Watch

The contract between the phone app (JS), its native extensions and the Watch app. Code for facts stays where it is:
the server computes lists and meals, the phone owns cook timers (they are not on the server, except as a copy in Sync Timers for people who use it).

## Pieces

| Piece | Where | Bundle id | Notes |
| --- | --- | --- | --- |
| Timer Live Activity | `src/features/cook` (expo-widgets) | `com.beezyworks.tavshil.ExpoWidgetsTarget` | Unchanged; no home-screen widgets any more. The Live Activity already has the `.small` supplemental family, so it shows in the Watch Smart Stack. |
| Plan widget | `targets/shopping-widget/TavshilPlanWidget.swift`, `PlanViews.swift` | `com.beezyworks.tavshil.shopping` (same extension) | WidgetKit kind `TavshilPlan`: what you cook next (with a Cook link) and today's prep. Fetches `GET /v1/up-next` (`meal` and `prep`) itself every 20 minutes, and again when the meal starts, so it is right with the app closed; the app also nudges it (`reloadPlanWidget`) when the plan or prep changes. Cached JSON (`PlanWidgetCache`) is used offline, but only if it is from today. |
| Shopping widget | `targets/shopping-widget/` (native SwiftUI, `@bacons/apple-targets`) | `com.beezyworks.tavshil.shopping` | WidgetKit kind `TavshilShopping`. Interactive: ticking a line runs an App Intent that PATCHes the server. |
| Shared Swift code | `targets/_shared/` (TavshilKit) | — | API client, models, credential store. Compiled into the shopping widget, the Watch app and its complications. |
| Native bridge module | `modules/tavshil-devices/` (local Expo module) | — | Credentials into the shared keychain, widget reloads, WatchConnectivity both ways. |
| Watch app | `targets/watch/` | `com.beezyworks.tavshil.watchkitapp` | SwiftUI, watchOS 10+, standalone-capable. Vertical pages: Shopping, Up next, Timers. Deep links `tavshil-watch://shopping`, `up-next`, `timers`. |
| Watch complications | `targets/watch-widgets/` | `com.beezyworks.tavshil.watchkitapp.complications` | WidgetKit kinds `TavshilWatchGlance` (next meal, or items left) and `TavshilWatchShopping`; accessoryCircular / Rectangular / Inline / Corner, also Smart Stack (relevance scores). |

`/ios` is generated (`expo prebuild`), never committed: every native change goes through config plugins and `targets/`.

## Credentials

- The phone mints a dedicated **write** API key with `POST /api/keys` `{ scope: 'write', name: 'Apple Watch and widgets' }`
  on sign-in (once per install; it remembers the key id), and revokes it with `DELETE /api/keys/:id` on sign-out.
- Native code calls the REST API at `${API_URL}/v1/...` with `Authorization: Bearer tsk_…`.
- Stored in the keychain, access group `$(AppIdentifierPrefix)com.beezyworks.tavshil.shared` (service
  `tavshil.devices`, account `credentials`), as JSON `{ apiUrl, key, keyId, householdTimeZone }`. App and shopping
  widget share it. The Watch has its own keychain: the phone sends the same JSON in the WatchConnectivity
  application context, and the Watch saves it in its own keychain, in the access group
  `$(AppIdentifierPrefix)com.beezyworks.tavshil.watch.shared` that the Watch app and its complications share.
- A 401 from `/v1` means the key was revoked: native code clears its credentials and shows "Open Tavshil on your
  iPhone to sign in".

## Server endpoints used by native code

- `GET /v1/shopping` and `PATCH /v1/shopping` `{ check: [{ key, checked }] }` (the response is the whole list).
- `GET /v1/sections` for section names and order (if that op exists; otherwise group by `sectionId` with names from the
  list response).
- `GET /v1/up-next`: the next meal the household cooks (not a guest meal, has dishes, not over yet in the household's
  time zone): `{ meal: { id, date, time, timeText, label, title, mainDish?: { title, versionId? }, startAt?, people? } | null, today }`.
  Same rule as `nextMeal` in `src/features/widget/model.ts`.

## Watch storage

- Keychain items (service `tavshil.cache`, in the same shared access group as the credentials; Watch app +
  complications on the Watch, app + shopping widget on iOS): the last shopping list, pending ticks and the last "up next" (`SharedDefaults`, `ShoppingCache`, `UpNextCache` in `targets/_shared/Cache.swift`).
- The Watch app writes them after every refresh and calls `WidgetCenter.shared.reloadAllTimelines()`. The
  complications' timeline provider also calls the API itself (8 s timeout) and falls back to the cache; it reloads every
  30 minutes.
- Ticking a line on the Watch works like the iOS widget: the tap is laid over the cache as a pending tick, then
  `PATCH /v1/shopping` (all pending ticks in one call, `ShoppingSync`); offline ticks stay pending and go out with the
  next sync.

## Phone → Watch (WatchConnectivity)

`updateApplicationContext` (latest state, delivered even when the Watch app is closed):

```json
{
  "v": 1,
  "credentials": { "apiUrl": "...", "key": "tsk_...", "keyId": "...", "householdTimeZone": "America/Chicago" } | null,
  "upNext": { "kicker": "Tonight’s dinner · 7:00", "title": "...", "sub": "Start at 4:30 · 6 people", "cookUrl": "tavshil://cook/..." } | null,
  "timers": [{ "id": "...", "label": "...", "recipeTitle": "...", "endsAt": 1764460000000 | null, "leftSec": 300, "totalSec": 600, "status": "running" | "paused" | "done" | "idle", "ringing": false, "quiet": false }],
  "sentAt": 1764460000000
}
```

`upNext` is the phone's `WidgetSnapshot.next`. The Watch shows it straight away and refreshes from `/v1/up-next` when
it can. Timer changes also go out with `sendMessage` when the Watch is reachable, so they show at once.

Rules both sides follow: the context is a property list, so there are no nulls (the phone drops null values at every
depth; a top-level `null` removes that key from the stored context). On the Watch an application context is the whole
state (a missing key means none: no `credentials` means signed out), a `sendMessage` is a patch (only the keys it has).

## Watch → Phone

`sendMessage(["timer": { "action": "pause" | "resume" | "addMinute" | "silence" | "clear", "id": "..." }])`. The
native module emits `onWatchCommand` to JS, which calls `timerActions` in `src/features/cook/timers.ts`. The phone
answers `{ ok: true }` (or `{ ok: false }` when JS is not listening). If the phone can't be reached, the timer buttons
are greyed out.

Timer alerts on the Watch: while a timer is running the Watch app schedules a local notification (asked as time-sensitive; without the entitlement it is an ordinary alert) for
`endsAt` (identifier = timer id; replaced or cancelled when the timer changes, pauses or is cleared), and buzzes
(`.notification` haptic) and jumps to the Timers page if the app is open when it rings. The phone keeps its own notification and in-app alarm, unchanged.

A timer with `quiet` true is rung by the Sync Timers app on the phone, and by iOS on the Watch with it. The Watch shows it
but neither schedules a notification nor buzzes.
