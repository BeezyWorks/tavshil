import type { TavshilDevices } from './types'

export type { DeviceCredentials, TavshilDevices } from './types'

/** Widgets and the Apple Watch are iOS only: on the web (and in tests) every call does nothing. */
const devices: TavshilDevices = {
  setCredentials: () => false,
  reloadShoppingWidget: () => {},
  reloadPlanWidget: () => {},
  updateWatchContext: () => false,
  sendWatchMessage: () => false,
  isWatchPaired: () => false,
  isWatchAppInstalled: () => false,
  isWatchReachable: () => false,
  onWatchCommand: () => () => {},
  onWatchState: () => () => {},
}

export default devices
