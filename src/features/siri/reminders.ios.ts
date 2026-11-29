import * as Calendar from 'expo-calendar'

import type { RemindersBridge } from './bridge'
import type { DeviceReminder } from './sync'

/** Completed reminders are only looked at this far back (keep mode syncs ticks, not history). */
const COMPLETED_DAYS = 60

const DAY = 86_400_000

/** Reminders from the last read, so marking one done or deleting it needs no second lookup. */
const seen = new Map<string, Calendar.ExpoCalendarReminder>()

async function reminderOf(id: string) {
  return seen.get(id) ?? (await Calendar.ExpoCalendarReminder.get(id))
}

export const reminders: RemindersBridge = {
  supported: true,

  async permission() {
    return (await Calendar.getRemindersPermissions()).status
  },

  async requestPermission() {
    return (await Calendar.requestRemindersPermissions()).granted
  },

  async lists() {
    const all = await Calendar.getCalendars(Calendar.EntityTypes.REMINDER)
    return all.filter((c) => c.allowsModifications).map((c) => ({ id: c.id, title: c.title }))
  },

  async read(listId, withCompleted) {
    const list = await Calendar.ExpoCalendar.get(listId)
    const open = await list.listReminders(null, null, Calendar.ReminderStatus.INCOMPLETE)
    const done = withCompleted
      ? await list.listReminders(
          new Date(Date.now() - COMPLETED_DAYS * DAY),
          new Date(Date.now() + DAY),
          Calendar.ReminderStatus.COMPLETED,
        )
      : []
    seen.clear()
    const out: DeviceReminder[] = []
    for (const [rows, completed] of [
      [open, false],
      [done, true],
    ] as const)
      for (const r of rows) {
        if (!r.id) continue
        seen.set(r.id, r)
        out.push({ id: r.id, title: r.title ?? '', creationDate: r.creationDate, completed })
      }
    return out
  },

  async complete(ids) {
    for (const id of ids) await (await reminderOf(id)).update({ completed: true })
  },

  async remove(ids) {
    for (const id of ids) await (await reminderOf(id)).delete()
  },
}
