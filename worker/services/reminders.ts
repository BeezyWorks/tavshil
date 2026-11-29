import { and, eq, inArray, isNull } from 'drizzle-orm'

import * as s from '../db/schema'
import { inChunks, type Actor, type Db } from './ctx'
import { applyShoppingUpdate, getShoppingList } from './shopping'

// ---------------------------------------------------------------------------------------------------------------
// Reminders bridge (BRIEF §9, "Siri (iOS)"). Siri writes "add carrots to my shopping list" to an Apple Reminders list;
// an opted-in phone reads that list and sends the items here. Each reminder is identified by a fingerprint the phones
// compute (normalized title + creation time, which iCloud keeps the same on every device), so a reminder becomes a
// shopping line exactly once, however many phones share the list and whichever runs first.

export interface ReminderItem {
  fingerprint: string
  text: string
  /** When the reminder was created (ISO). Kept for the record; the fingerprint already includes it. */
  createdAt?: string
  completed: boolean
}

/** `pending`: claimed by another device that has not added the line yet; keep the reminder until it is `known`. */
export type ReminderStatus = 'imported' | 'known' | 'pending' | 'ignored'

/** A claim with no line after this long belongs to a device that failed midway; the next device takes it over. */
const STALE_CLAIM_MS = 60_000

export async function importReminders(db: Db, actor: Actor, input: { items: ReminderItem[] }) {
  const hid = actor.householdId
  const items = [...new Map(input.items.map((i) => [i.fingerprint, i])).values()]
  const have = new Map(
    (
      await inChunks(
        items.map((i) => i.fingerprint),
        (part) =>
          db
            .select()
            .from(s.reminderImports)
            .where(
              and(
                eq(s.reminderImports.householdId, hid),
                isNull(s.reminderImports.deletedAt),
                inArray(s.reminderImports.fingerprint, part),
              ),
            ),
      )
    ).map((r) => [r.fingerprint, r]),
  )

  const status = new Map<string, ReminderStatus>()
  // Claim each new, open reminder first (unique index + insert-or-ignore): only the device whose insert lands adds
  // the line, so two phones running at once never add it twice.
  const claimed: { text: string; id: string }[] = []
  for (const item of items) {
    const text = item.text.trim().replace(/\s+/g, ' ')
    const prior = have.get(item.fingerprint)
    if (prior?.lineKey) {
      status.set(item.fingerprint, 'known')
      continue
    }
    if (prior) {
      // Claimed but never added: another device is mid-import, or failed before adding the line.
      const stale = Date.now() - prior.importedAt > STALE_CLAIM_MS
      if (!stale || item.completed || !text) {
        status.set(item.fingerprint, 'pending')
        continue
      }
      // Take the claim over, only if nobody else did in the meantime (compare-and-set on importedAt).
      const [row] = await db
        .update(s.reminderImports)
        .set({ importedAt: Date.now() })
        .where(
          and(
            eq(s.reminderImports.id, prior.id),
            isNull(s.reminderImports.lineKey),
            eq(s.reminderImports.importedAt, prior.importedAt),
          ),
        )
        .returning()
      if (!row) status.set(item.fingerprint, 'pending')
      else {
        claimed.push({ text, id: row.id })
        status.set(item.fingerprint, 'imported')
      }
      continue
    }
    if (item.completed || !text) {
      status.set(item.fingerprint, 'ignored')
      continue
    }
    const [row] = await db
      .insert(s.reminderImports)
      .values({ householdId: hid, fingerprint: item.fingerprint, importedAt: Date.now() })
      .onConflictDoNothing()
      .returning()
    if (!row)
      status.set(item.fingerprint, 'pending') // another device got there first and is adding it
    else {
      claimed.push({ text, id: row.id })
      status.set(item.fingerprint, 'imported')
    }
  }
  if (claimed.length) {
    const { added } = await applyShoppingUpdate(db, actor, {
      addManual: claimed.map((c) => c.text),
    })
    for (let i = 0; i < claimed.length; i++)
      await db
        .update(s.reminderImports)
        .set({ lineKey: added[i] })
        .where(eq(s.reminderImports.id, claimed[i].id))
  }

  // Reminders already imported: sync the done state both ways (for "keep it in Reminders" mode).
  const known = items.filter((i) => {
    const imp = have.get(i.fingerprint)
    return imp?.lineKey && !imp.doneAt
  })
  const checked: string[] = []
  if (known.length) {
    const lines = await db
      .select()
      .from(s.shoppingList)
      .where(and(eq(s.shoppingList.householdId, hid), isNull(s.shoppingList.deletedAt)))
    const lineOf = (key: string) =>
      lines.find((l) => (l.ingredientId ? `ing:${l.ingredientId}` : `manual:${l.id}`) === key)
    const check: { key: string; checked: boolean }[] = []
    const done: string[] = []
    for (const item of known) {
      const imp = have.get(item.fingerprint)!
      const key = imp.lineKey!
      const line = lineOf(key)
      if (item.completed) {
        // Done in Reminders: tick the line, and remember it so a later re-add of the same item is not undone by it.
        if (line && !line.checked) check.push({ key, checked: true })
        done.push(imp.id)
      } else if (line ? line.checked : key.startsWith('manual:')) {
        // Ticked (or removed) in Tavshil: the device can mark the reminder done.
        checked.push(item.fingerprint)
      }
    }
    if (check.length) await applyShoppingUpdate(db, actor, { check })
    if (done.length)
      await db
        .update(s.reminderImports)
        .set({ doneAt: Date.now() })
        .where(inArray(s.reminderImports.id, done))
  }

  return {
    results: items.map((i) => ({ fingerprint: i.fingerprint, status: status.get(i.fingerprint)! })),
    /** Reminders still open on the device whose shopping line is now checked: mark them done. */
    checked,
    importedCount: claimed.length,
    ...(await getShoppingList(db, actor)),
  }
}
