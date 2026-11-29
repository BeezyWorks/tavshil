/**
 * The pure half of the Siri bridge (BRIEF §9): fingerprints and the decisions about what to send to the server and
 * what to do to Reminders with its answer. No native modules, no I/O, so it is unit-tested.
 */

export type SiriMode = 'delete' | 'keep'

/** A reminder as read from the device's Reminders list. `id` is local to this device. */
export interface DeviceReminder {
  id: string
  title: string
  creationDate: Date | string | number | null | undefined
  completed: boolean
}

export interface SiriSettings {
  enabled: boolean
  /** The chosen Reminders list on this device: its id (device-local) and title (to find it again). */
  listId: string | null
  listTitle: string | null
  mode: SiriMode
}

export const DEFAULT_SIRI_SETTINGS: SiriSettings = {
  enabled: false,
  listId: null,
  listTitle: null,
  mode: 'delete',
}

/** Case, spacing and Unicode form do not change what an item is: "Carrots " and "carrots" are one. */
export function normalizeTitle(title: string): string {
  return title.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
}

/**
 * Identifies a reminder across devices: normalized title + creation time to the second. iCloud keeps the creation
 * date the same on every phone, while ids differ per device. Null when there is no usable creation date (it cannot be
 * told apart from another with the same title, so it is left alone).
 */
export function fingerprint(
  title: string,
  creationDate: Date | string | number | null | undefined,
): string | null {
  if (creationDate === null || creationDate === undefined || creationDate === '') return null
  const ms = new Date(creationDate).getTime()
  if (!Number.isFinite(ms)) return null
  const text = normalizeTitle(title)
  if (!text) return null
  const second = new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z')
  return `${text}|${second}`
}

export interface SendItem {
  fingerprint: string
  text: string
  createdAt: string
  completed: boolean
}

/** The server accepts this many items in one call. */
export const MAX_ITEMS = 200

/**
 * What to tell the server. Open reminders always. Completed ones only in keep mode, where a tick in Reminders ticks the
 * line in Tavshil; in delete mode a finished reminder is none of our business. Open first if there are too many.
 */
export function planSend(reminders: DeviceReminder[], mode: SiriMode, max = MAX_ITEMS): SendItem[] {
  const open: SendItem[] = []
  const done: SendItem[] = []
  const seen = new Set<string>()
  for (const r of reminders) {
    if (r.completed && mode !== 'keep') continue
    const fp = fingerprint(r.title, r.creationDate)
    if (!fp || seen.has(fp)) continue
    seen.add(fp)
    const text = r.title.trim().replace(/\s+/g, ' ')
    if (!text) continue
    const item = {
      fingerprint: fp,
      text,
      createdAt: new Date(r.creationDate as Date | string | number).toISOString(),
      completed: r.completed,
    }
    ;(r.completed ? done : open).push(item)
  }
  return [...open, ...done].slice(0, max)
}

export interface ImportAnswer {
  /** `pending`: another phone claimed it and has not added it yet; keep the reminder until it is `known`. */
  results: { fingerprint: string; status: 'imported' | 'known' | 'pending' | 'ignored' }[]
  /** Open reminders whose line is ticked in Tavshil. */
  checked: string[]
}

export interface SyncActions {
  /** Reminders to delete (delete mode): open ones now on the shopping list. */
  remove: string[]
  /** Reminders to mark done (keep mode): open ones whose line is ticked in Tavshil. */
  complete: string[]
}

/**
 * What to do to Reminders once the server has answered. Delete mode removes each open reminder that is now on the
 * list (imported, or already known from this or the other phone). Keep mode leaves them and marks done the ones whose
 * line has been ticked in Tavshil. Anything the server did not mention is left alone.
 */
export function planActions(
  reminders: DeviceReminder[],
  answer: ImportAnswer,
  mode: SiriMode,
): SyncActions {
  const status = new Map(answer.results.map((r) => [r.fingerprint, r.status]))
  const checked = new Set(answer.checked)
  const remove: string[] = []
  const complete: string[] = []
  for (const r of reminders) {
    if (r.completed) continue
    const fp = fingerprint(r.title, r.creationDate)
    if (!fp) continue
    const s = status.get(fp)
    if (mode === 'delete') {
      if (s === 'imported' || s === 'known') remove.push(r.id)
    } else if (checked.has(fp)) complete.push(r.id)
  }
  return { remove, complete }
}

/** The list to offer first: one named like a shopping list. */
export function defaultList<T extends { title: string }>(lists: T[]): T | undefined {
  const named = (re: RegExp) => lists.find((l) => re.test(l.title))
  return named(/\bshopping\b/i) ?? named(/\bgrocer/i)
}

/**
 * The list this device means: by its id, else by its title when only one list has it (ids can change if Reminders
 * is reset; two lists with one name are ambiguous, so none is picked).
 */
export function resolveList<T extends { id: string; title: string }>(
  lists: T[],
  want: { listId: string | null; listTitle: string | null },
): T | undefined {
  const byId = lists.find((l) => l.id === want.listId)
  if (byId) return byId
  if (!want.listTitle) return undefined
  const same = lists.filter((l) => l.title === want.listTitle)
  return same.length === 1 ? same[0] : undefined
}

/** Reads saved settings defensively (anything unexpected falls back to the defaults). */
export function parseSettings(raw: string | null): SiriSettings {
  try {
    const p = JSON.parse(raw ?? 'null') as Partial<SiriSettings> | null
    if (!p || typeof p !== 'object') return DEFAULT_SIRI_SETTINGS
    return {
      enabled: p.enabled === true,
      listId: typeof p.listId === 'string' ? p.listId : null,
      listTitle: typeof p.listTitle === 'string' ? p.listTitle : null,
      mode: p.mode === 'keep' ? 'keep' : 'delete',
    }
  } catch {
    return DEFAULT_SIRI_SETTINGS
  }
}
