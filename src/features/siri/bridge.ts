/** What the Siri bridge needs from the phone's Reminders. `reminders.ios.ts` implements it; elsewhere it is a no-op. */
import type { DeviceReminder } from './sync'

export type RemindersPermission = 'granted' | 'denied' | 'undetermined'

export interface ReminderList {
  id: string
  title: string
}

export interface RemindersBridge {
  /** True only on iOS, where Reminders can be read. Everything else reports nothing and does nothing. */
  readonly supported: boolean
  permission(): Promise<RemindersPermission>
  /** Asks the system (once; later it answers with the current state). True when granted. */
  requestPermission(): Promise<boolean>
  lists(): Promise<ReminderList[]>
  /** Open reminders of the list, plus recently completed ones when `withCompleted`. */
  read(listId: string, withCompleted: boolean): Promise<DeviceReminder[]>
  /** Marks these reminders done. */
  complete(ids: string[]): Promise<void>
  /** Deletes these reminders. */
  remove(ids: string[]): Promise<void>
}
