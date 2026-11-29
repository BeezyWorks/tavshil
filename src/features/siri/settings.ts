import { useSyncExternalStore } from 'react'

import { storage } from '@/lib/storage'

import { parseSettings, type SiriSettings } from './sync'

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
