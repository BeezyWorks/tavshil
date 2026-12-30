import { timerStatus } from '@tavshil/core/src/cook'

import type { TimerOp, TimersView } from '@/lib/api/types'

import type { CookTimerEntry } from './timers'

// Keeps cook timers in step with Sync Timers, the BeezyWorks app that rings timers as real alarms. For someone who has
// it on a phone, each cook timer is also one of theirs there: pausing or cancelling it in either app does it in both.
// Tavshil's own timer always starts first and rings by itself until Sync Timers says it has this phone covered, so no
// signal, no app or a server that is down can never lose a ring.

/** What the link needs from the app, so it can be tested without one. */
export interface LinkHost {
  now(): number
  signedIn(): boolean
  newId(): string
  entries(): CookTimerEntry[]
  /** This phone as Sync Timers names it ("iPhone"), or null where it can't ring: the web, Android, not installed. */
  phoneName(): string | null
  list(): Promise<TimersView>
  send(op: TimerOp): Promise<TimersView>
  /** Worth trying the same thing again later (no signal, server down). */
  canRetry(e: unknown): boolean
  /** Changed elsewhere, or who rings it changed. `retimed`: it now ends at another time, or was paused or resumed. */
  update(entry: CookTimerEntry, retimed: boolean): void
  /** Cancelled, or its ring was stopped, elsewhere. */
  remove(id: string): void
}

const SOON = 1_500
const LATER = 4_000
/** How long after a change to keep checking quickly whether the phone has set its alarm. */
const SETTLING = 15_000
/** A change that couldn't be sent for this long no longer matters. */
const GIVE_UP = 60 * 60_000

/** "Step 3" says nothing outside the recipe. */
export const remoteLabel = (e: Pick<CookTimerEntry, 'label' | 'recipeTitle' | 'stepIndex'>) =>
  (/^Step \d+$/.test(e.label) ? `${e.recipeTitle}, step ${e.stepIndex + 1}` : e.label)
    .trim()
    .slice(0, 80)
    .trim()

export function createLink(host: LinkHost) {
  let queue: { op: TimerOp; since: number }[] = []
  /** Goes up with every change made here, so an answer from before it is not taken for news. */
  let rev = 0
  let busy = false
  let lastSent = 0
  let wake: ReturnType<typeof setTimeout> | undefined
  /** Timers whose ring was stopped here. Those stay on the list, to be restarted or cleared. */
  const stoppedHere = new Set<string>()

  const linked = () => host.entries().filter((e) => e.remoteId)
  const push = (op: TimerOp) => {
    rev++
    queue.push({ op, since: host.now() })
    void tick()
  }

  /** Call with a timer that was started, paused, resumed or given time; keep what comes back. */
  function stands(entry: CookTimerEntry): CookTimerEntry {
    const at = host.now()
    if (!host.signedIn()) return { ...entry, quiet: false }
    const { totalSec, endsAt, leftSec } = entry
    if (entry.remoteId) {
      stoppedHere.delete(entry.remoteId)
      const time = endsAt === null ? { leftSec } : { endsAt }
      push({ op: 'set', id: entry.remoteId, set: { totalSec, at, ...time } })
      return { ...entry, quiet: false }
    }
    // One that isn't running can't be started there; it is when it resumes.
    if (endsAt === null) return { ...entry, quiet: false }
    const id = host.newId()
    push({ op: 'start', id, label: remoteLabel(entry), totalSec, endsAt, at })
    return { ...entry, remoteId: id, quiet: false }
  }

  function renamed(entry: CookTimerEntry) {
    if (entry.remoteId) push({ op: 'label', id: entry.remoteId, label: remoteLabel(entry) })
  }

  /** The person stopped its ring, which leaves it ringing for anyone else it was shared with. */
  function dismissed(entry: CookTimerEntry) {
    if (!entry.remoteId || entry.endsAt === null) return
    stoppedHere.add(entry.remoteId)
    push({ op: 'dismiss', id: entry.remoteId, endsAt: entry.endsAt })
  }

  /** It was reset or thrown away. */
  function ended(entry: CookTimerEntry) {
    if (!entry.remoteId) return
    if (timerStatus(entry, host.now()) === 'done') dismissed(entry)
    else push({ op: 'cancel', id: entry.remoteId })
  }

  /** Stop following Sync Timers. With `ringHere`, Tavshil goes back to ringing everything itself. */
  function forget(ringHere: boolean) {
    rev++
    queue = []
    for (const e of linked())
      host.update({ ...e, remoteId: undefined, ...(ringHere && { quiet: false }) }, ringHere)
  }

  function take(view: TimersView, sent?: TimerOp) {
    if (!view.linked) return forget(true)
    const phone = host.phoneName()
    for (const e of linked()) {
      const r = view.timers.find((t) => t.id === e.remoteId)
      if (!r) {
        const gone = { ...e, remoteId: undefined }
        // It ended there just before it was given more time here: what was asked for last wins.
        if (sent?.op === 'set' && sent.id === e.remoteId) host.update(stands(gone), false)
        else if (stoppedHere.delete(e.remoteId!)) host.update(gone, false)
        else host.remove(e.id)
        continue
      }
      // This person stopped its ring elsewhere; it may still ring for others.
      if (!r.rings && r.endsAt !== null && r.endsAt <= host.now() && !stoppedHere.has(r.id)) {
        host.remove(e.id)
        continue
      }
      const mine = r.phones.filter((p) => p.name === phone)
      const next: CookTimerEntry = {
        ...e,
        endsAt: r.endsAt,
        leftSec: r.endsAt === null ? r.leftSec : e.leftSec,
        totalSec: r.totalSec,
        label: r.label && r.label !== remoteLabel(e) ? r.label : e.label,
        // Not told apart by more than a name, so every phone called this must have it.
        quiet: !r.rings || (r.endsAt !== null && mine.length > 0 && mine.every((p) => p.isSet)),
      }
      const retimed = next.endsAt !== e.endsAt || (r.endsAt === null && next.leftSec !== e.leftSec)
      if (
        retimed ||
        next.totalSec !== e.totalSec ||
        next.label !== e.label ||
        next.quiet !== Boolean(e.quiet)
      )
        host.update(next, retimed)
    }
  }

  async function sendAll(): Promise<void> {
    while (queue.length) {
      const head = queue[0]
      const before = rev
      const drop = () => {
        queue = queue.filter((q) => q !== head)
      }
      let view: TimersView
      try {
        view = await host.send(head.op)
      } catch (e) {
        if (host.canRetry(e) && host.now() - head.since < GIVE_UP) return
        drop()
        const lost = head.op.op === 'start' && linked().find((x) => x.remoteId === head.op.id)
        if (lost) host.update({ ...lost, remoteId: undefined }, false)
        continue
      }
      // Signed out meanwhile.
      if (!queue.includes(head)) return
      drop()
      lastSent = host.now()
      if (!view.linked || rev === before) take(view, head.op)
    }
  }

  /** Send what is waiting, or else look for changes made elsewhere. Then again in a few seconds, while there is a need. */
  async function tick(): Promise<void> {
    if (busy) return
    busy = true
    clearTimeout(wake)
    try {
      if (queue.length) await sendAll()
      else if (linked().length && host.signedIn()) {
        const before = rev
        const view = await host.list()
        if (rev === before) take(view)
      }
    } catch {
      // Try again below.
    } finally {
      busy = false
    }
    if (!queue.length && !linked().length) return
    const settling =
      host.now() - lastSent < SETTLING &&
      host.phoneName() !== null &&
      linked().some((e) => e.endsAt !== null && !e.quiet)
    wake = setTimeout(() => void tick(), settling ? SOON : LATER)
  }

  return { stands, renamed, dismissed, ended, forget, tick }
}
