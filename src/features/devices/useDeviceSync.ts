import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { AppState, Platform } from 'react-native'

import { onSessionEnd, useAccount } from '@/features/account/store'
import { isRinging, timerActions, useTimerEntries } from '@/features/cook/timers'
import type { WidgetSnapshot } from '@/features/widget/model'
import { useHouseholdInfo } from '@/lib/api/hooks'
import { API_URL, USE_MOCK } from '@/lib/config'

import devices from '../../../modules/tavshil-devices'
import { ensureDeviceKey, forgetDeviceKey, revokeDeviceKey, type DeviceKey } from './deviceKey'
import {
  applyWatchCommand,
  deviceCredentials,
  parseWatchCommand,
  watchContext,
  watchTimers,
  watchUpNext,
} from './model'

// Sign-out revokes the key (needs the session, so it runs before it ends); an expired session can only forget it.
if (Platform.OS === 'ios') {
  onSessionEnd((reason) => (reason === 'signOut' ? revokeDeviceKey() : forgetDeviceKey()))
}

/**
 * Keeps the shopping widget and the Apple Watch in step with the app. Mount once, signed in (iOS only).
 *
 * - Mints the device key once and hands native code the credentials (keychain for the widget, application context
 *   for the Watch).
 * - Reloads the shopping widget whenever the shopping list changes here, and refetches the list when the app comes
 *   back to the front, so ticks made in the widget or on the Watch show up.
 * - Pushes the next meal and the cook timers to the Watch, and does what the Watch asks of a timer.
 */
function useNativeDeviceSync(next: WidgetSnapshot['next'] | null) {
  const qc = useQueryClient()
  const userId = useAccount().user?.id ?? null
  const timeZone = useHouseholdInfo().data?.location.timeZone
  const entries = useTimerEntries()

  // ---- The device key ----
  const [deviceKey, setDeviceKey] = useState<DeviceKey | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!userId || USE_MOCK) return
    let alive = true
    void ensureDeviceKey(userId).then((k) => alive && setDeviceKey(k))
    return () => {
      alive = false
    }
  }, [userId, attempt])

  // ---- Credentials -> keychain and Watch ----
  const credentials = deviceCredentials({
    apiUrl: API_URL,
    key: deviceKey?.key ?? null,
    keyId: deviceKey?.keyId ?? null,
    householdTimeZone: timeZone,
  })
  const credentialsJson = JSON.stringify(credentials)
  useEffect(() => {
    if (!credentials) return
    devices.setCredentials(credentials)
    devices.updateWatchContext(watchContext({ credentials }, Date.now()))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the JSON is the identity of `credentials`
  }, [credentialsJson])

  // ---- Shopping: widget reloads and foreground refetch ----
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const unsubscribe = qc.getQueryCache().subscribe((event) => {
      const key = event.query.queryKey
      // The whole list, not a meal's slice of it; a fetch result or an edit written to the cache.
      if (key.length !== 1 || key[0] !== 'shopping') return
      if (event.type !== 'updated' || event.action.type !== 'success') return
      clearTimeout(timer)
      timer = setTimeout(() => devices.reloadShoppingWidget(), 400)
    })
    return () => {
      unsubscribe()
      clearTimeout(timer)
    }
  }, [qc])

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return
      // Ticks made in the widget or on the Watch while the app was away.
      void qc.invalidateQueries({ queryKey: ['shopping'] })
      // No key yet (offline at sign-in)? Try again.
      if (!deviceKey) setAttempt((n) => n + 1)
    })
    return () => sub.remove()
  }, [qc, deviceKey])

  // ---- Up next -> Watch ----
  const upNext = watchUpNext(next)
  const upNextJson = JSON.stringify(upNext)
  useEffect(() => {
    devices.updateWatchContext(watchContext({ upNext }, Date.now()))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the JSON is the identity of `upNext`
  }, [upNextJson])

  // ---- Timers -> Watch ----
  // A running timer changes state when it ends with no edit, so wake up then too.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    setNow(Date.now())
    const ends = entries.filter((e) => e.endsAt !== null).map((e) => e.endsAt as number)
    if (ends.length === 0) return
    const wait = Math.max(0, Math.min(...ends) - Date.now()) + 50
    const h = setTimeout(() => setNow(Date.now()), wait)
    return () => clearTimeout(h)
  }, [entries])
  const timers = watchTimers(entries, now, isRinging)
  const timersJson = JSON.stringify(timers)
  const firstTimers = useRef(true)
  useEffect(() => {
    const patch = watchContext({ timers }, Date.now())
    devices.updateWatchContext(patch)
    // Live too, so the Watch updates at once when it is on screen. Not for the first, empty, push at launch.
    if (!firstTimers.current || timers.length > 0) devices.sendWatchMessage(patch)
    firstTimers.current = false
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the JSON is the identity of `timers`
  }, [timersJson])

  // ---- Watch -> timers ----
  const latest = useRef(entries)
  latest.current = entries
  useEffect(
    () =>
      devices.onWatchCommand((message) => {
        const cmd = parseWatchCommand(message)
        if (cmd) applyWatchCommand(cmd, latest.current, timerActions)
      }),
    [],
  )
}

export const useDeviceSync: (next: WidgetSnapshot['next'] | null) => void =
  Platform.OS === 'ios' ? useNativeDeviceSync : () => undefined
