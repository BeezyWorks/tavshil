import type { RemindersBridge } from './bridge'

/** Web and Android: no Reminders to read, so the bridge does nothing. (`reminders.ios.ts` is the real one.) */
export const reminders: RemindersBridge = {
  supported: false,
  permission: async () => 'denied',
  requestPermission: async () => false,
  lists: async () => [],
  read: async () => [],
  complete: async () => undefined,
  remove: async () => undefined,
}
