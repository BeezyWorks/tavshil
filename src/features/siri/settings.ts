import { useSyncExternalStore } from 'react'

import { storage } from '@/lib/storage'

import { parseSettings, parseSyncStatus, type SiriSettings, type SiriSyncStatus } from './sync'

/** Per-device Siri settings: Reminders access is per phone, so these are not in the household. */
const KEY = 'tavshil.siri'

let current: SiriSettings = parseSettings(storage.get(KEY))
const listeners = new Set<() => void>()

export const getSiriSettings = () => current

export function setSiriSettings(patch: Partial<SiriSettings>) {
  current = { ...current, ...patch }
  storage.set(KEY, JSON.stringify(current))
  listeners.forEach((l) => l())
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function useSiriSettings(): [SiriSettings, (patch: Partial<SiriSettings>) => void] {
  const value = useSyncExternalStore(subscribe, getSiriSettings, getSiriSettings)
  return [value, setSiriSettings]
}

// ---- The last sync's outcome (per device), for the status line in the Siri card ----

const STATUS_KEY = 'tavshil.siri.status'

let status: SiriSyncStatus | null = parseSyncStatus(storage.get(STATUS_KEY))
const statusListeners = new Set<() => void>()

export function setSiriSyncStatus(next: SiriSyncStatus) {
  status = next
  storage.set(STATUS_KEY, JSON.stringify(next))
  statusListeners.forEach((l) => l())
}

function subscribeStatus(cb: () => void) {
  statusListeners.add(cb)
  return () => statusListeners.delete(cb)
}

const getStatus = () => status

export function useSiriSyncStatus(): SiriSyncStatus | null {
  return useSyncExternalStore(subscribeStatus, getStatus, getStatus)
}
