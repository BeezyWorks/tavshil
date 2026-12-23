import * as Linking from 'expo-linking'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { AppState, Platform } from 'react-native'

import {
  addTime,
  newTimer,
  pauseTimer,
  remainingSec,
  resetTimer,
  startTimer,
  timerId,
  timerStatus,
  trayTimers,
  type CookTimer,
} from '@tavshil/core/src/cook'

import { getAccount, onSessionEnd } from '@/features/account/store'
import { api } from '@/lib/api/client'
import { ApiError } from '@/lib/api/http'
import { USE_MOCK } from '@/lib/config'
import { uuid } from '@/lib/uuid'

import { startAlarm, stopAlarm } from './alarm'
import { createLink } from './link'
import { endLiveActivity, syncLiveActivity } from './liveActivity'
import { cancelRing, scheduleRing } from './notifications'

/** A cook-mode timer plus what the ring needs to say. */
export interface CookTimerEntry extends CookTimer {
  recipeTitle: string
  scale: number
  /** The same timer in Sync Timers, when the cook uses it (see `link.ts`). */
  remoteId?: string
  /** Sync Timers rings this one here (or the cook told it not to), so Tavshil doesn't. */
  quiet?: boolean
}

type StepTimer = Pick<CookTimerEntry, 'versionId' | 'stepIndex' | 'label' | 'totalSec'> & {
  recipeTitle: string
  scale: number
}

// Timers outlive the screen: leaving cook mode, or moving between steps, never stops one.
let entries: CookTimerEntry[] = []
const listeners = new Set<() => void>()
function commit(next: CookTimerEntry[]) {
  entries = next
  listeners.forEach((l) => l())
}
// Timers whose alarm the cook has already silenced (or acted on), so it does not ring again.
const silenced = new Set<string>()
const find = (id: string) => entries.find((e) => e.id === id)
function put(entry: CookTimerEntry) {
  commit(
    entries.some((e) => e.id === entry.id)
      ? entries.map((e) => (e.id === entry.id ? entry : e))
      : [...entries, entry],
  )
}
/** `covered`: Sync Timers has been showing it, so don't flash a second lock-screen countdown while it catches up. */
function sync(entry: CookTimerEntry, now: number, covered = false) {
  if (entry.endsAt === null || entry.quiet) void cancelRing(entry.id)
  else void scheduleRing(entry, remainingSec(entry, now), entry.recipeTitle, entry.scale)
  // Running and paused timers get a lock-screen countdown; a reset one has nothing to show.
  if (timerStatus(entry, now) === 'idle' || entry.quiet) endLiveActivity(entry.id)
  else if (!covered) syncLiveActivity(entry)
}

/** Whether Sync Timers is on this phone. Only iOS has it; a browser answers yes to any link. */
let installed = false
async function lookForSyncTimers() {
  if (Platform.OS !== 'ios') return
  installed = await Linking.canOpenURL('baderechtimers://').catch(() => false)
}
void lookForSyncTimers()

const link = createLink({
  now: Date.now,
  newId: uuid,
  signedIn: () => !USE_MOCK && getAccount().status === 'signedIn',
  entries: () => entries,
  phoneName: () =>
    installed ? (Platform.OS === 'ios' && Platform.isPad ? 'iPad' : 'iPhone') : null,
  list: () => api.getTimers(),
  send: (op) => api.sendTimer(op),
  canRetry: (e) => e instanceof ApiError && (e.status === 0 || e.status === 429 || e.status >= 500),
  update(entry, retimed) {
    const before = find(entry.id)
    if (!before) return
    if (retimed) silenced.delete(entry.id)
    put(entry)
    if (retimed || Boolean(before.quiet) !== Boolean(entry.quiet)) sync(entry, Date.now())
    else if (before.label !== entry.label && !entry.quiet) syncLiveActivity(entry)
  },
  silence(id) {
    silenced.add(id)
    void cancelRing(id)
    commit([...entries])
  },
  remove: drop,
})
// What Sync Timers has set still rings there, so those stay quiet here.
onSessionEnd(() => link.forget(false))

/** Take a timer off the list, and everything it had on this device with it. */
function drop(id: string) {
  silenced.delete(id)
  void cancelRing(id)
  endLiveActivity(id)
  commit(entries.filter((e) => e.id !== id))
}

/** A timer the cook changed here: keep it, tell Sync Timers, and set its ring. */
function change(next: CookTimerEntry, now: number) {
  const covered = Boolean(next.quiet)
  const entry = link.stands(next)
  put(entry)
  sync(entry, now, covered)
}
const withMeta = (
  base: CookTimer,
  from: { recipeTitle: string; scale: number },
): CookTimerEntry => ({
  ...base,
  recipeTitle: from.recipeTitle,
  scale: from.scale,
})

export const timerActions = {
  /** Start, resume, or restart the timer for a step. */
  start(init: StepTimer, now = Date.now()) {
    silenced.delete(timerId(init.versionId, init.stepIndex))
    const base = find(timerId(init.versionId, init.stepIndex)) ?? withMeta(newTimer(init), init)
    if (timerStatus(base, now) === 'running') return
    const started = { ...base, ...startTimer(base, now) }
    change({ ...started, recipeTitle: init.recipeTitle, scale: init.scale }, now)
  },
  pause(id: string, now = Date.now()) {
    silenced.delete(id)
    const t = find(id)
    if (!t || t.endsAt === null) return
    change({ ...t, ...pauseTimer(t, now) }, now)
  },
  reset(id: string) {
    silenced.delete(id)
    const t = find(id)
    if (!t) return
    link.ended(t)
    const next = { ...t, ...resetTimer(t), remoteId: undefined, quiet: false }
    put(next)
    sync(next, Date.now())
  },
  addMinute(id: string, now = Date.now()) {
    timerActions.addSeconds(id, 60, now)
  },
  /** Add time to a timer, running, paused or already up (which restarts it). */
  addSeconds(id: string, sec: number, now = Date.now()) {
    silenced.delete(id)
    const t = find(id)
    if (!t) return
    change({ ...t, ...addTime(t, now, sec) }, now)
  },
  /** Rename a running timer (its step's saved label is changed separately). */
  setLabel(id: string, label: string) {
    const t = find(id)
    if (!t) return
    const next = { ...t, label }
    put(next)
    link.renamed(next)
    if (!next.quiet) syncLiveActivity(next)
  },
  /** Stop the ring for every timer that is up; the timers stay so you can restart or clear them. */
  silence() {
    const now = Date.now()
    entries
      .filter((e) => timerStatus(e, now) === 'done' && !silenced.has(e.id))
      .forEach((e) => {
        silenced.add(e.id)
        link.dismissed(e)
      })
    commit([...entries]) // a new array, so subscribers re-render
  },
  /** Drop a timer (one that rang, or that you no longer want). */
  clear(id: string) {
    const t = find(id)
    if (t && !silenced.has(id)) link.ended(t)
    drop(id)
  },
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
export const useTimerEntries = () =>
  useSyncExternalStore(
    subscribe,
    () => entries,
    () => entries,
  )

/** The current time, ticking every second while `active`, so countdowns redraw. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const h = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(h)
  }, [active])
  return now
}

/** A timer that is up and whose alarm has not been silenced. */
export const isRinging = (e: CookTimerEntry, now: number) =>
  timerStatus(e, now) === 'done' && !silenced.has(e.id) && !e.quiet

const ringingEntries = (all: CookTimerEntry[], now: number) => all.filter((e) => isRinging(e, now))

/**
 * Plays the in-app alarm when a timer ends, on any screen. Mount once at the root. (With the app
 * in the background the scheduled notification rings instead.)
 */
export function useTimerAlarm(): CookTimerEntry | undefined {
  const all = useTimerEntries()
  // The clock lives in state: the compiler would otherwise cache a render-time Date.now() and
  // never notice a timer ending.
  const [now, setNow] = useState(() => Date.now())
  // Back in front: Sync Timers may have been installed, or a timer changed there.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void lookForSyncTimers().then(link.tick)
    })
    return () => sub.remove()
  }, [])
  // Wake up when the next running timer ends; nothing needs to tick until then.
  useEffect(() => {
    setNow(Date.now())
    const ends = all.filter((e) => e.endsAt !== null).map((e) => e.endsAt as number)
    if (ends.length === 0) return
    const wait = Math.max(0, Math.min(...ends) - Date.now()) + 50
    const h = setTimeout(() => setNow(Date.now()), wait)
    return () => clearTimeout(h)
  }, [all])
  const first = ringingEntries(all, now)[0]
  const ringing = first !== undefined
  useEffect(() => {
    if (ringing) startAlarm()
    else stopAlarm()
  }, [ringing])
  return first
}

/** The timers to show in the tray, and whether any is counting down (so the clock must tick). */
export function useTray() {
  const all = useTimerEntries()
  const running = all.some((e) => e.endsAt !== null)
  const now = useNow(running)
  const tray = trayTimers(all, now) as CookTimerEntry[]
  const ringingIds = new Set(ringingEntries(all, now).map((e) => e.id))
  return { all, tray, now, running, ringingIds, status: (t: CookTimer) => timerStatus(t, now) }
}
