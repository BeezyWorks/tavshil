import { requireOptionalNativeModule } from 'expo'

import type { DeviceCredentials, TavshilDevices } from './types'

export type { DeviceCredentials, TavshilDevices } from './types'

interface Native {
  setCredentials(json: string | null): boolean
  reloadShoppingWidget(): void
  reloadPlanWidget(): void
  updateWatchContext(json: string): boolean
  sendWatchMessage(json: string): boolean
  isWatchPaired(): boolean
  isWatchAppInstalled(): boolean
  isWatchReachable(): boolean
  addListener(event: 'onWatchCommand', listener: (e: { json: string }) => void): { remove(): void }
  addListener(event: 'onWatchState', listener: () => void): { remove(): void }
}

/** Null where the module is not linked (Expo Go, a build from before it existed). */
const native = requireOptionalNativeModule<Native>('TavshilDevices')

/** Every call is guarded: a widget or a Watch is a convenience and must never break the app. */
function safe<T>(fallback: T, run: (n: Native) => T): T {
  if (!native) return fallback
  try {
    return run(native)
  } catch {
    return fallback
  }
}

const noop = { remove() {} }

const devices: TavshilDevices = {
  setCredentials: (creds: DeviceCredentials | null) =>
    safe(false, (n) => n.setCredentials(creds ? JSON.stringify(creds) : null)),
  reloadShoppingWidget: () => safe(undefined, (n) => n.reloadShoppingWidget()),
  reloadPlanWidget: () => safe(undefined, (n) => n.reloadPlanWidget()),
  updateWatchContext: (patch) => safe(false, (n) => n.updateWatchContext(JSON.stringify(patch))),
  sendWatchMessage: (message) => safe(false, (n) => n.sendWatchMessage(JSON.stringify(message))),
  isWatchPaired: () => safe(false, (n) => n.isWatchPaired()),
  isWatchAppInstalled: () => safe(false, (n) => n.isWatchAppInstalled()),
  isWatchReachable: () => safe(false, (n) => n.isWatchReachable()),
  onWatchCommand: (listener) => {
    const sub = safe(noop, (n) =>
      n.addListener('onWatchCommand', (e) => {
        try {
          const message = JSON.parse(e.json)
          if (message && typeof message === 'object') listener(message)
        } catch {
          // Not JSON: ignore.
        }
      }),
    )
    return () => sub.remove()
  },
  onWatchState: (listener) => {
    const sub = safe(noop, (n) => n.addListener('onWatchState', listener))
    return () => sub.remove()
  },
}

export default devices
