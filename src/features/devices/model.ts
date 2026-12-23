import type { CookTimerEntry } from '@/features/cook/timers'
import type { WidgetSnapshot } from '@/features/widget/model'
import { timerStatus, type TimerStatus } from '@tavshil/core/src/cook'

import type { DeviceCredentials } from '../../../modules/tavshil-devices/types'

// The phone -> Watch contract (docs/apple-devices.md), as pure functions so it can be tested.

/** Bump when the shape of the Watch context changes incompatibly. */
export const WATCH_CONTEXT_VERSION = 1

/** `timers[]` of the Watch context. */
export interface WatchTimer {
  id: string
  label: string
  recipeTitle: string
  /** Epoch ms when it rings; null unless running. */
  endsAt: number | null
  leftSec: number
  totalSec: number
  status: TimerStatus
  /** Up and not silenced yet. */
  ringing: boolean
  /** Sync Timers rings it on the phone, and iOS on the Watch with it: show it, don't alert. */
  quiet: boolean
}

/** `upNext` of the Watch context: the phone's `WidgetSnapshot.next`, without the plan link. */
export interface WatchUpNext {
  kicker: string
  title: string
  sub: string
  cookUrl: string | null
}

export function watchTimers(
  entries: CookTimerEntry[],
  now: number,
  isRinging: (e: CookTimerEntry, now: number) => boolean,
): WatchTimer[] {
  return entries.map((e) => ({
    id: e.id,
    label: e.label,
    recipeTitle: e.recipeTitle,
    endsAt: e.endsAt,
    leftSec: e.leftSec,
    totalSec: e.totalSec,
    status: timerStatus(e, now),
    ringing: isRinging(e, now),
    quiet: Boolean(e.quiet),
  }))
}

export function watchUpNext(next: WidgetSnapshot['next'] | undefined): WatchUpNext | null {
  if (!next) return null
  return { kicker: next.kicker, title: next.title, sub: next.sub, cookUrl: next.cookUrl }
}

/** What native code needs to call the API; null until the key exists. */
export function deviceCredentials(input: {
  apiUrl: string
  key: string | null
  keyId: string | null
  householdTimeZone: string | null | undefined
}): DeviceCredentials | null {
  if (!input.key || !input.keyId || !input.apiUrl) return null
  return {
    apiUrl: input.apiUrl,
    key: input.key,
    keyId: input.keyId,
    householdTimeZone: input.householdTimeZone ?? null,
  }
}

/**
 * A patch for the Watch's application context. Keys that are `undefined` are left out (the native side keeps what it
 * had); `null` clears a key on the Watch.
 */
export function watchContext(
  parts: {
    credentials?: DeviceCredentials | null
    upNext?: WatchUpNext | null
    timers?: WatchTimer[]
  },
  now: number,
): Record<string, unknown> {
  const out: Record<string, unknown> = { v: WATCH_CONTEXT_VERSION, sentAt: now }
  if (parts.credentials !== undefined) out.credentials = parts.credentials
  if (parts.upNext !== undefined) out.upNext = parts.upNext
  if (parts.timers !== undefined) out.timers = parts.timers
  return out
}

// ---- Watch -> phone ----

export type WatchTimerAction = 'pause' | 'resume' | 'addMinute' | 'silence' | 'clear'
export interface WatchTimerCommand {
  action: WatchTimerAction
  /** Not needed for `silence`, which stops every ringing timer. */
  id: string | null
}

const ACTIONS: readonly string[] = ['pause', 'resume', 'addMinute', 'silence', 'clear']

/** `{ timer: { action, id } }` from the Watch, or null for anything else. */
export function parseWatchCommand(message: unknown): WatchTimerCommand | null {
  if (!message || typeof message !== 'object') return null
  const t = (message as { timer?: unknown }).timer
  if (!t || typeof t !== 'object') return null
  const { action, id } = t as { action?: unknown; id?: unknown }
  if (typeof action !== 'string' || !ACTIONS.includes(action)) return null
  if (id !== undefined && id !== null && typeof id !== 'string') return null
  if (action !== 'silence' && !id) return null
  return { action: action as WatchTimerAction, id: id ?? null }
}

/** The pieces of `timerActions` a Watch command can reach. */
export interface TimerControls {
  start(init: {
    versionId: string
    stepIndex: number
    label: string
    totalSec: number
    recipeTitle: string
    scale: number
  }): void
  pause(id: string): void
  addMinute(id: string): void
  silence(): void
  clear(id: string): void
}

/** Do what the Watch asked. False when the timer is gone (it was cleared on the phone meanwhile). */
export function applyWatchCommand(
  cmd: WatchTimerCommand,
  entries: CookTimerEntry[],
  controls: TimerControls,
): boolean {
  if (cmd.action === 'silence') {
    controls.silence()
    return true
  }
  const entry = entries.find((e) => e.id === cmd.id)
  if (!entry || !cmd.id) return false
  switch (cmd.action) {
    case 'pause':
      controls.pause(cmd.id)
      return true
    case 'resume':
      // `start` with the existing entry resumes it (or restarts one that has rung).
      controls.start({
        versionId: entry.versionId,
        stepIndex: entry.stepIndex,
        label: entry.label,
        totalSec: entry.totalSec,
        recipeTitle: entry.recipeTitle,
        scale: entry.scale,
      })
      return true
    case 'addMinute':
      controls.addMinute(cmd.id)
      return true
    case 'clear':
      controls.clear(cmd.id)
      return true
    default:
      return false
  }
}
