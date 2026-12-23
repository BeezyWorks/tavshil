import * as Notifications from 'expo-notifications'
import { useRouter, type Href } from 'expo-router'
import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'

import type { CookTimer } from '@tavshil/core/src/cook'

import { getAlarmSound } from '@/lib/prefs'
import { formatClock } from '@/lib/units'

import { ALARM_SOUNDS } from './sounds'

/** Where a notification tap should land: the recipe being cooked, on the step the timer belongs to. */
export interface TimerTarget {
  versionId: string
  step: number
  scale?: number
}

/** Local notifications need a native build; on the web the in-app timers are all there is. */
export const canNotify = Platform.OS !== 'web'

/** `data.kind` on a prep reminder (see `features/reminders`), whose `data.url` is where a tap goes. */
export const PREP_REMINDER_KIND = 'prep-reminder'

export const cookHref = (t: TimerTarget): Href =>
  `/cook/${t.versionId}?step=${t.step}${t.scale && t.scale !== 1 ? `&scale=${t.scale}` : ''}` as Href

let configured = false
/**
 * Android plays a notification's sound through its channel, not the notification, so each alarm
 * sound is its own channel. It also has to exist before Android 13 will ask for permission.
 */
async function alarmChannel(): Promise<string | undefined> {
  if (Platform.OS !== 'android') return undefined
  const { label, file } = ALARM_SOUNDS[getAlarmSound()]
  const id = `timer-${file.replace('.wav', '')}`
  await Notifications.setNotificationChannelAsync(id, {
    name: `Cooking timers (${label})`,
    importance: Notifications.AndroidImportance.MAX,
    sound: file,
  })
  return id
}

/**
 * While the app is open the in-app alarm does the ringing, so the scheduled notification is
 * suppressed: no banner, no second sound. Safe to call more than once.
 */
export function configureNotifications() {
  if (!canNotify || configured) return
  configured = true
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: false,
      shouldShowList: false,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  })
}

export async function ensurePermission(): Promise<boolean> {
  if (!canNotify) return false
  try {
    await alarmChannel()
    const current = await Notifications.getPermissionsAsync()
    if (current.granted) return true
    if (!current.canAskAgain) return false
    return (await Notifications.requestPermissionsAsync()).granted
  } catch {
    return false
  }
}

/** Goes up whenever a timer's ring is set or cancelled, so a slower, older request can tell it is out of date. */
const latest = new Map<string, number>()

/** Schedule the ring for when the timer ends. Replaces any earlier ring for the same timer. */
export async function scheduleRing(
  timer: CookTimer,
  secondsLeft: number,
  recipeTitle: string,
  scale: number,
) {
  if (!canNotify || secondsLeft < 1) return
  await cancelRing(timer.id)
  const mine = latest.get(timer.id)
  const asked = Date.now()
  if (!(await ensurePermission())) return
  const target: TimerTarget = { versionId: timer.versionId, step: timer.stepIndex, scale }
  try {
    const channelId = await alarmChannel()
    // Cancelled or changed while the permission question was up.
    if (latest.get(timer.id) !== mine) return
    // That question can take a while to answer, and the timer didn't wait.
    const seconds = Math.max(1, secondsLeft - Math.round((Date.now() - asked) / 1000))
    await Notifications.scheduleNotificationAsync({
      identifier: timer.id,
      content: {
        title: `Timer is up: ${formatClock(timer.totalSec)}`,
        body: `${recipeTitle} · step ${timer.stepIndex + 1}. Tap to go back to it.`,
        sound: ALARM_SOUNDS[getAlarmSound()].file,
        interruptionLevel: 'timeSensitive',
        data: { ...target },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds,
        repeats: false,
        channelId,
      },
    })
  } catch {
    // A refused schedule must never stop the on-screen timer.
  }
}

/** Cancel the pending ring, and clear it from Notification Center if it already fired. */
export async function cancelRing(id: string) {
  if (!canNotify) return
  latest.set(id, (latest.get(id) ?? 0) + 1)
  try {
    await Notifications.cancelScheduledNotificationAsync(id)
  } catch {
    // Nothing scheduled under that id.
  }
  try {
    await Notifications.dismissNotificationAsync(id)
  } catch {
    // Nothing delivered under that id.
  }
}

/**
 * Tapping a ring takes you to the step it belongs to, whether the app was closed, in the background
 * or open on another screen. Mount once, near the root.
 */
function useNativeTimerTapRouting(onTap?: () => void) {
  const router = useRouter()
  const handled = useRef<string | null>(null)
  const response = Notifications.useLastNotificationResponse()
  useEffect(() => {
    if (!response) return
    const id = response.notification.request.identifier
    if (handled.current === id) return
    handled.current = id
    const data = response.notification.request.content.data as
      (Partial<TimerTarget> & { kind?: string; url?: string }) | undefined
    // A prep reminder opens the recipe or the prep list; it is not a timer, so nothing to silence.
    if (data?.kind === PREP_REMINDER_KIND) {
      if (data.url) router.navigate(data.url as Href)
      return
    }
    onTap?.()
    if (!data?.versionId || typeof data.step !== 'number') return
    router.navigate(cookHref({ versionId: data.versionId, step: data.step, scale: data.scale }))
  }, [response, router, onTap])
}

/** `canNotify` never changes at runtime, so choosing the hook here keeps hook order stable. */
export const useTimerTapRouting: (onTap?: () => void) => void = canNotify
  ? useNativeTimerTapRouting
  : () => undefined
