/** What the native side needs to call the REST API. Same JSON as the keychain item and the Watch context. */
export interface DeviceCredentials {
  apiUrl: string
  key: string
  keyId: string
  householdTimeZone: string | null
}

/** The JS API of the TavshilDevices native module (iOS). Everything is a no-op elsewhere. */
export interface TavshilDevices {
  /** Write (or, with null, clear) the credentials in the shared keychain and reload the shopping widget. */
  setCredentials(creds: DeviceCredentials | null): boolean
  /** Redraw the shopping widget from the server now (after the list changed in the app). */
  reloadShoppingWidget(): void
  /** Redraw the home-screen plan widget (what you cook next, today's prep) from the server now. */
  reloadPlanWidget(): void
  /**
   * Merge keys into the Watch's application context (`credentials`, `upNext`, `timers`, ...; null removes a key) and
   * send it. False when no Watch app is installed.
   */
  updateWatchContext(patch: Record<string, unknown>): boolean
  /** Live message to the Watch (timer changes); false unless the Watch app is reachable. */
  sendWatchMessage(message: Record<string, unknown>): boolean
  isWatchPaired(): boolean
  isWatchAppInstalled(): boolean
  isWatchReachable(): boolean
  /** A message from the Watch (`{ timer: { action, id } }`). Returns the unsubscribe function. */
  onWatchCommand(listener: (message: Record<string, unknown>) => void): () => void
  /** Pairing, install or reachability changed. */
  onWatchState(listener: () => void): () => void
}
