import type { QueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api/client'

import { reminders } from './reminders'
import { getSiriSettings, setSiriSyncStatus } from './settings'
import {
  errorText,
  fingerprint,
  planActions,
  planSend,
  resolveList,
  type SiriSyncStatus,
  type SiriSyncStep,
} from './sync'

/** Runs closer together than this are skipped (launch, foreground and screen focus often arrive in a burst). */
const MIN_GAP_MS = 4000

let running = false
let lastEnd = 0

type Outcome = SiriSyncStatus extends infer S ? (S extends unknown ? Omit<S, 'at'> : never) : never

/**
 * One pass of the Siri bridge: read the chosen Reminders list, send it to Tavshil, then delete (or mark done) what
 * the answer says. Only when the toggle is on. Never throws: the outcome (or the step that failed) is saved as the
 * status the Siri card shows, and the next trigger tries again. Overlapping runs are skipped, and back-to-back ones
 * too unless `force` (the "Sync now" button).
 */
export async function runSiriSync(qc: QueryClient, { force = false } = {}): Promise<void> {
  const settings = getSiriSettings()
  if (!reminders.supported || !settings.enabled || running) return
  if (!force && Date.now() - lastEnd < MIN_GAP_MS) return
  running = true
  let step: SiriSyncStep = 'permission'
  const done = (o: Outcome) => setSiriSyncStatus({ ...o, at: Date.now() } as SiriSyncStatus)
  try {
    if ((await reminders.permission()) !== 'granted') return done({ kind: 'noPermission' })
    step = 'lists'
    const list = resolveList(await reminders.lists(), settings)
    if (!list) return done({ kind: 'noList' })
    step = 'read'
    const keep = settings.mode === 'keep'
    const onDevice = await reminders.read(list.id, keep)
    const items = planSend(onDevice, settings.mode)
    if (!items.length) {
      const open = onDevice.filter((r) => !r.completed)
      return done({
        kind: 'nothing',
        list: list.title,
        open: open.length,
        usable: open.filter((r) => fingerprint(r.title, r.creationDate)).length,
      })
    }
    step = 'send'
    const answer = await api.importReminders(items)
    // Turned off while the request was in flight: stop touching Reminders.
    if (!getSiriSettings().enabled) return
    step = 'update'
    const { remove, complete } = planActions(onDevice, answer, settings.mode)
    if (remove.length) await reminders.remove(remove)
    if (complete.length) await reminders.complete(complete)
    if (answer.importedCount > 0 || answer.checked.length > 0) {
      qc.setQueryData(['shopping'], answer.lines)
      await qc.invalidateQueries({
        queryKey: ['shopping'],
        predicate: (q) => q.queryKey.length > 1,
      })
    }
    done({
      kind: 'sent',
      list: list.title,
      sent: items.length,
      imported: answer.importedCount,
      pending: answer.results.filter((r) => r.status === 'pending').length,
      removed: remove.length,
    })
  } catch (e) {
    console.warn('Siri sync failed; it will try again later.', e)
    done({ kind: 'error', step, message: errorText(e) })
  } finally {
    running = false
    lastEnd = Date.now()
  }
}
