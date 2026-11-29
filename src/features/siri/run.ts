import type { QueryClient } from '@tanstack/react-query'

import { api } from '@/lib/api/client'

import { reminders } from './reminders'
import { getSiriSettings } from './settings'
import { planActions, planSend, resolveList } from './sync'

/** Runs closer together than this are skipped (launch, foreground and screen focus often arrive in a burst). */
const MIN_GAP_MS = 4000

let running = false
let lastEnd = 0

/**
 * One pass of the Siri bridge: read the chosen Reminders list, send it to Tavshil, then delete (or mark done) what
 * the answer says. Only when the toggle is on and permission is granted. Never throws; a failure is logged and the
 * next trigger tries again. Overlapping and back-to-back runs are skipped.
 */
export async function runSiriSync(qc: QueryClient): Promise<void> {
  const settings = getSiriSettings()
  if (!reminders.supported || !settings.enabled || running) return
  if (Date.now() - lastEnd < MIN_GAP_MS) return
  running = true
  try {
    if ((await reminders.permission()) !== 'granted') return
    const list = resolveList(await reminders.lists(), settings)
    if (!list) return
    const keep = settings.mode === 'keep'
    const onDevice = await reminders.read(list.id, keep)
    const items = planSend(onDevice, settings.mode)
    if (!items.length) return
    const answer = await api.importReminders(items)
    // Turned off while the request was in flight: stop touching Reminders.
    if (!getSiriSettings().enabled) return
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
  } catch (e) {
    console.warn('Siri sync failed; it will try again later.', e)
  } finally {
    running = false
    lastEnd = Date.now()
  }
}
