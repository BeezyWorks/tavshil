import { api } from '@/lib/api/client'
import { API_URL } from '@/lib/config'
import { storage } from '@/lib/storage'
import { DEVICES } from '@/lib/strings'

import devices from '../../../modules/tavshil-devices'

const KEY = 'tavshil.deviceKey'

/** The key the shopping widget and the Apple Watch use, minted once per sign-in on this phone. */
export interface DeviceKey {
  key: string
  keyId: string
  /** Which API it works against (a dev build and a store build differ) and for whom. */
  apiUrl: string
  userId: string
}

export const deviceKeyStore = {
  get(): DeviceKey | null {
    try {
      const k = JSON.parse(storage.get(KEY) ?? 'null')
      return k && typeof k.key === 'string' && typeof k.keyId === 'string' ? k : null
    } catch {
      return null
    }
  },
  set: (k: DeviceKey | null) => storage.set(KEY, k ? JSON.stringify(k) : null),
}

let minting: Promise<DeviceKey | null> | null = null

/** The stored key for this user and API, or a freshly minted one. Never throws; null when it could not be made. */
export function ensureDeviceKey(userId: string): Promise<DeviceKey | null> {
  const have = deviceKeyStore.get()
  if (have && have.userId === userId && have.apiUrl === API_URL) return Promise.resolve(have)
  minting ??= (async () => {
    try {
      // Another account's key (or another server's) is of no use here; it is revoked from that account's settings.
      const made = await api.createApiKey('write', DEVICES.keyName)
      const fresh: DeviceKey = { key: made.key, keyId: made.id, apiUrl: API_URL, userId }
      deviceKeyStore.set(fresh)
      return fresh
    } catch {
      return null
    } finally {
      minting = null
    }
  })()
  return minting
}

/** Sign-out: revoke the key on the server and take it off this phone, the widget and the Watch. */
export async function revokeDeviceKey(): Promise<void> {
  const have = deviceKeyStore.get()
  forgetDeviceKey()
  if (!have) return
  try {
    await api.revokeApiKey(have.keyId)
  } catch {
    // Offline: the key stays on the server until it is removed from the API keys list.
  }
}

/** Take the key off this phone, the widget and the Watch (the server may have revoked it already). */
export function forgetDeviceKey() {
  deviceKeyStore.set(null)
  devices.setCredentials(null)
  devices.updateWatchContext({
    v: 1,
    credentials: null,
    upNext: null,
    timers: [],
    sentAt: Date.now(),
  })
}
