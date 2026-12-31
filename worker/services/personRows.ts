// What happens to the rows that point at a person when that person is merged into another one or removed. Statements
// only (no reads), so callers can run them in the same transaction as the change that needs them.
import { and, eq, inArray, isNull, notExists, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'

import * as s from '../db/schema'
import type { Db } from './ctx'

type PersonRow = typeof s.persons.$inferSelect

/**
 * Folds `from` into `into`, two rows for the same human in one household: meals, constraints, rules, notes, likes and
 * serving history move over, and `from` is retired. Nothing about allergies is lost: a constraint is only dropped when
 * `into` already has the same one at least as strict. They are coming to a meal if either row was.
 */
export function mergePersonStatements(db: Db, from: PersonRow, into: PersonRow): unknown[] {
  const now = Date.now()
  const retired = { deletedAt: now }
  const moved = { personId: into.id }

  const att = alias(s.mealAttendees, 'att')
  const served = alias(s.servedLog, 'served')
  const react = alias(s.reactions, 'react')
  const con = alias(s.constraints, 'con')
  const rule = alias(s.personRules, 'rule')

  const patch: Partial<typeof s.persons.$inferInsert> = {}
  if (from.birthDate && (!into.birthDate || (into.birthDateApprox && !from.birthDateApprox))) {
    patch.birthDate = from.birthDate
    patch.birthDateApprox = from.birthDateApprox
  }
  if (from.spicy && !into.spicy) patch.spicy = from.spicy
  if (from.isChild) patch.isChild = true
  // The placeholder an account without a name starts with.
  if (into.name === 'Me') patch.name = from.name

  return [
    // Meals: the pair (meal, person) is unique, retired rows included.
    db
      .update(s.mealAttendees)
      .set({ deletedAt: null })
      .where(
        and(
          eq(s.mealAttendees.personId, into.id),
          inArray(
            s.mealAttendees.mealId,
            db
              .select({ id: att.mealId })
              .from(att)
              .where(and(eq(att.personId, from.id), isNull(att.deletedAt))),
          ),
        ),
      ),
    db
      .update(s.mealAttendees)
      .set(moved)
      .where(
        and(
          eq(s.mealAttendees.personId, from.id),
          notExists(
            db
              .select({ one: sql`1` })
              .from(att)
              .where(and(eq(att.personId, into.id), eq(att.mealId, s.mealAttendees.mealId))),
          ),
        ),
      ),
    db.update(s.mealAttendees).set(retired).where(eq(s.mealAttendees.personId, from.id)),

    db
      .update(s.servedLog)
      .set(moved)
      .where(
        and(
          eq(s.servedLog.personId, from.id),
          notExists(
            db
              .select({ one: sql`1` })
              .from(served)
              .where(
                and(
                  eq(served.personId, into.id),
                  eq(served.mealId, s.servedLog.mealId),
                  eq(served.versionId, s.servedLog.versionId),
                ),
              ),
          ),
        ),
      ),
    db.update(s.servedLog).set(retired).where(eq(s.servedLog.personId, from.id)),

    // One standing reaction per person and version: `into`'s own wins.
    db
      .update(s.reactions)
      .set(moved)
      .where(
        and(
          eq(s.reactions.personId, from.id),
          isNull(s.reactions.deletedAt),
          notExists(
            db
              .select({ one: sql`1` })
              .from(react)
              .where(
                and(
                  eq(react.personId, into.id),
                  eq(react.versionId, s.reactions.versionId),
                  eq(react.layerHouseholdId, s.reactions.layerHouseholdId),
                  isNull(react.deletedAt),
                ),
              ),
          ),
        ),
      ),
    db
      .update(s.reactions)
      .set(retired)
      .where(and(eq(s.reactions.personId, from.id), isNull(s.reactions.deletedAt))),

    db
      .update(s.constraints)
      .set(moved)
      .where(
        and(
          eq(s.constraints.personId, from.id),
          isNull(s.constraints.deletedAt),
          notExists(
            db
              .select({ one: sql`1` })
              .from(con)
              .where(
                and(
                  eq(con.personId, into.id),
                  isNull(con.deletedAt),
                  eq(con.tagType, s.constraints.tagType),
                  eq(con.tag, s.constraints.tag),
                  sql`${con.activeWhen} = ${s.constraints.activeWhen}`,
                  sql`${con.layerHouseholdId} IS ${s.constraints.layerHouseholdId}`,
                  or(eq(con.severity, 'strict'), eq(s.constraints.severity, 'flexible')),
                  sql`(${s.constraints.note} IS NULL OR ${s.constraints.note} = ${con.note})`,
                ),
              ),
          ),
        ),
      ),
    db
      .update(s.constraints)
      .set(retired)
      .where(and(eq(s.constraints.personId, from.id), isNull(s.constraints.deletedAt))),

    db
      .update(s.personRules)
      .set(moved)
      .where(
        and(
          eq(s.personRules.personId, from.id),
          isNull(s.personRules.deletedAt),
          notExists(
            db
              .select({ one: sql`1` })
              .from(rule)
              .where(
                and(
                  eq(rule.personId, into.id),
                  isNull(rule.deletedAt),
                  eq(rule.rule, s.personRules.rule),
                  sql`${rule.layerHouseholdId} IS ${s.personRules.layerHouseholdId}`,
                ),
              ),
          ),
        ),
      ),
    db
      .update(s.personRules)
      .set(retired)
      .where(and(eq(s.personRules.personId, from.id), isNull(s.personRules.deletedAt))),

    db.update(s.notes).set({ aboutPersonId: into.id }).where(eq(s.notes.aboutPersonId, from.id)),
    // Other hosts who linked a contact to this profile, and the links it was shared with.
    db
      .update(s.personLinks)
      .set({ realPersonId: into.id })
      .where(eq(s.personLinks.realPersonId, from.id)),
    db
      .update(s.shareLinks)
      .set({ targetId: into.id })
      .where(and(eq(s.shareLinks.kind, 'profile'), eq(s.shareLinks.targetId, from.id))),

    ...(Object.keys(patch).length
      ? [db.update(s.persons).set(patch).where(eq(s.persons.id, into.id))]
      : []),
    db.update(s.persons).set(retired).where(eq(s.persons.id, from.id)),
  ]
}

/**
 * Retires people and everything entered about them, so the routine purge can erase it all (it keeps a row that
 * something live still points at). At most 80 ids at a time (see `chunks`).
 */
export function retirePeopleStatements(db: Db, ids: string[]): unknown[] {
  const now = Date.now()
  const set = { deletedAt: now }
  return [
    db
      .update(s.mealAttendees)
      .set(set)
      .where(and(inArray(s.mealAttendees.personId, ids), isNull(s.mealAttendees.deletedAt))),
    db
      .update(s.servedLog)
      .set(set)
      .where(and(inArray(s.servedLog.personId, ids), isNull(s.servedLog.deletedAt))),
    db
      .update(s.reactions)
      .set(set)
      .where(and(inArray(s.reactions.personId, ids), isNull(s.reactions.deletedAt))),
    db
      .update(s.constraints)
      .set(set)
      .where(and(inArray(s.constraints.personId, ids), isNull(s.constraints.deletedAt))),
    db
      .update(s.personRules)
      .set(set)
      .where(and(inArray(s.personRules.personId, ids), isNull(s.personRules.deletedAt))),
    db
      .update(s.notes)
      .set(set)
      .where(and(inArray(s.notes.aboutPersonId, ids), isNull(s.notes.deletedAt))),
    db
      .update(s.personLinks)
      .set(set)
      .where(and(inArray(s.personLinks.ghostPersonId, ids), isNull(s.personLinks.deletedAt))),
    db
      .update(s.personLinks)
      .set(set)
      .where(and(inArray(s.personLinks.realPersonId, ids), isNull(s.personLinks.deletedAt))),
    db
      .update(s.shareLinks)
      .set({ revokedAt: now, snapshot: {} })
      .where(
        and(
          eq(s.shareLinks.kind, 'profile'),
          inArray(s.shareLinks.targetId, ids),
          isNull(s.shareLinks.revokedAt),
        ),
      ),
    db
      .update(s.persons)
      .set(set)
      .where(and(inArray(s.persons.id, ids), isNull(s.persons.deletedAt))),
  ]
}
