import { and, asc, eq, inArray, isNull, or } from 'drizzle-orm'

import * as s from '../db/schema'
import { nameKey, type Catalog } from './catalog'
import { ApiError, conflict, invalid, notFound, type Actor, type Db } from './ctx'

// ---------------------------------------------------------------------------------------------------------------
// Sections (BRIEF §9): how a household splits its shopping list, by store (Costco, Trader Joe's) or by aisle (Produce,
// Dairy). Optional; with none the shopping list is one list. A section is remembered per item (carrots -> Costco), not
// per line, so it holds whether the carrots come from a planned recipe or were typed in. Items with no section of their
// own go to the default section when there is one, else to none. A line can also be moved for this trip only (the
// shopping row's `sectionId`), which leaves the item's rule alone. All of it is code, not judgment.

type SectionRow = typeof s.sections.$inferSelect

export const sectionView = (r: SectionRow) => ({
  id: r.id,
  name: r.name,
  position: r.position,
  isDefault: r.isDefault,
})

const liveSections = (db: Db, householdId: string) =>
  db
    .select()
    .from(s.sections)
    .where(and(eq(s.sections.householdId, householdId), isNull(s.sections.deletedAt)))
    .orderBy(asc(s.sections.position), asc(s.sections.createdAt))

export async function listSections(db: Db, actor: Actor) {
  return (await liveSections(db, actor.householdId)).map(sectionView)
}

/** The sections with the items remembered for each ("Costco: carrots, London broil"), names sorted. */
export async function listSectionsWithItems(db: Db, actor: Actor) {
  const [rows, items] = await Promise.all([
    liveSections(db, actor.householdId),
    db
      .select({
        sectionId: s.sectionItems.sectionId,
        nameKey: s.sectionItems.nameKey,
        name: s.ingredients.name,
      })
      .from(s.sectionItems)
      .leftJoin(s.ingredients, eq(s.ingredients.id, s.sectionItems.ingredientId))
      .where(
        and(eq(s.sectionItems.householdId, actor.householdId), isNull(s.sectionItems.deletedAt)),
      ),
  ])
  const names = new Map<string, Set<string>>()
  for (const it of items) {
    if (!names.has(it.sectionId)) names.set(it.sectionId, new Set())
    names.get(it.sectionId)!.add((it.name ?? it.nameKey).toLowerCase())
  }
  return rows.map((r) => ({
    ...sectionView(r),
    items: [...(names.get(r.id) ?? [])].sort((a, b) => a.localeCompare(b)),
  }))
}

const clean = (name: string) => name.trim().replace(/\s+/g, ' ')

/** Names compare case-insensitively with curly and straight apostrophes alike ("Trader Joe’s"). */
const sectionKey = (name: string) => nameKey(name.replace(/[’‘]/g, "'"))

/** A section by id or name. */
export function pickSection<T extends { id: string; name: string }>(
  rows: T[],
  ref: string,
): T | undefined {
  const k = sectionKey(ref)
  return rows.find((r) => r.id === ref) ?? rows.find((r) => sectionKey(r.name) === k)
}

function distance(a: string, b: string) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = row
  }
  return prev[b.length]
}

/** The section a misspelled name most likely meant ("castaco" -> Costco), if any is close enough. */
export function closestSection<T extends { name: string }>(rows: T[], ref: string): T | undefined {
  const k = sectionKey(ref)
  let best: { row: T; d: number } | undefined
  for (const row of rows) {
    const d = distance(k, sectionKey(row.name))
    if (!best || d < best.d) best = { row, d }
  }
  return best && best.d <= Math.max(2, Math.floor(k.length / 3)) ? best.row : undefined
}

/** The error for a section that does not exist: says which sections do, and the near match, so the AI can ask. */
export function noSuchSection(rows: { name: string }[], ref: string) {
  const miss = (msg: string) => new ApiError(404, 'not_found', msg)
  if (!rows.length)
    return miss(
      `There is no section "${ref}": the household has no sections yet. Ask the host whether to create it (manage_sections create or set_up); do not create it unasked. Nothing was changed.`,
    )
  const near = closestSection(rows, ref)
  return miss(
    `There is no section "${ref}". ` +
      (near ? `Did you mean "${near.name}"? Ask the host before assigning. ` : '') +
      `The household's sections are: ${rows.map((r) => r.name).join(', ')}. If it is a new section, ask the host whether to create it (manage_sections create); do not create it unasked. Nothing was changed.`,
  )
}

export async function findSection(db: Db, actor: Actor, ref: string): Promise<SectionRow> {
  const rows = await liveSections(db, actor.householdId)
  const found = pickSection(rows, ref)
  if (!found) throw noSuchSection(rows, ref)
  return found
}

/** Rewrites positions 0..n-1 in the order given (the rest follow) and keeps at most one default. */
async function settle(db: Db, householdId: string, order?: string[]) {
  const rows = await liveSections(db, householdId)
  if (!rows.length) return []
  const rank = new Map((order ?? []).map((id, i) => [id, i]))
  const sorted = [...rows].sort(
    (a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || a.position - b.position,
  )
  const defaults = sorted.filter((r) => r.isDefault)
  const keep = defaults[0]?.id ?? null
  const stmts = sorted
    .map((r, i) => ({ r, i }))
    .filter(({ r, i }) => r.position !== i || r.isDefault !== (r.id === keep))
    .map(({ r, i }) =>
      db
        .update(s.sections)
        .set({ position: i, isDefault: r.id === keep })
        .where(eq(s.sections.id, r.id)),
    )
  if (stmts.length) await db.batch(stmts as never)
  return liveSections(db, householdId)
}

export async function createSection(
  db: Db,
  actor: Actor,
  input: { name: string; default?: boolean },
) {
  const name = clean(input.name)
  if (!name) throw invalid('A section needs a name')
  const rows = await liveSections(db, actor.householdId)
  if (pickSection(rows, name)) throw conflict(`There is already a section called "${name}"`)
  const [created] = await db
    .insert(s.sections)
    .values({
      householdId: actor.householdId,
      name,
      position: rows.length,
      // A default is optional: only a section asked to be one.
      isDefault: !!input.default,
    })
    .returning()
  if (input.default && rows.some((r) => r.isDefault))
    await db
      .update(s.sections)
      .set({ isDefault: false })
      .where(
        and(
          eq(s.sections.householdId, actor.householdId),
          isNull(s.sections.deletedAt),
          eq(s.sections.isDefault, true),
          // Not the one just made.
          or(...rows.map((r) => eq(s.sections.id, r.id))),
        ),
      )
  return sectionView(created)
}

export async function renameSection(db: Db, actor: Actor, ref: string, name: string) {
  const section = await findSection(db, actor, ref)
  const next = clean(name)
  if (!next) throw invalid('A section needs a name')
  const rows = await liveSections(db, actor.householdId)
  const clash = pickSection(
    rows.filter((r) => r.id !== section.id),
    next,
  )
  if (clash) throw conflict(`There is already a section called "${next}"`)
  const [row] = await db
    .update(s.sections)
    .set({ name: next })
    .where(eq(s.sections.id, section.id))
    .returning()
  return sectionView(row)
}

/** Sections in the order given (ids or names); any left out keep their order after them. */
export async function reorderSections(db: Db, actor: Actor, refs: string[]) {
  const rows = await liveSections(db, actor.householdId)
  const ids = refs.map((r) => {
    const f = pickSection(rows, r)
    if (!f) throw notFound(`Section "${r}"`)
    return f.id
  })
  return (await settle(db, actor.householdId, ids)).map(sectionView)
}

/** Makes one section the default, or with null leaves the household with none. */
export async function setDefaultSection(db: Db, actor: Actor, ref: string | null) {
  const section = ref === null ? null : await findSection(db, actor, ref)
  const rows = await liveSections(db, actor.householdId)
  const stmts = rows
    .filter((r) => r.isDefault !== (r.id === section?.id))
    .map((r) =>
      db
        .update(s.sections)
        .set({ isDefault: r.id === section?.id })
        .where(eq(s.sections.id, r.id)),
    )
  if (stmts.length) await db.batch(stmts as never)
  return listSections(db, actor)
}

/** Deletes a section and clears its assignments and one-trip moves: those items go to the default, if any. */
export async function deleteSection(db: Db, actor: Actor, ref: string) {
  const section = await findSection(db, actor, ref)
  const now = Date.now()
  await db.batch([
    db
      .update(s.sectionItems)
      .set({ deletedAt: now })
      .where(eq(s.sectionItems.sectionId, section.id)),
    db
      .update(s.shoppingList)
      .set({ sectionId: null })
      .where(eq(s.shoppingList.sectionId, section.id)),
    db
      .update(s.sections)
      .set({ deletedAt: now, isDefault: false })
      .where(eq(s.sections.id, section.id)),
  ])
  await settle(db, actor.householdId)
  return { deleted: true, sections: await listSections(db, actor) }
}

/**
 * "Set up my sections: Schnucks (default), Costco, Trader Joe's": creates the ones that do not exist, keeps the ones that
 * do (matched by name) and puts them in this order. Sections not listed are left as they are, after these.
 */
export async function setUpSections(
  db: Db,
  actor: Actor,
  input: { name: string; default?: boolean }[],
) {
  const seen = new Set<string>()
  for (const st of input) {
    const k = sectionKey(clean(st.name))
    if (!k) throw invalid('A section needs a name')
    if (seen.has(k)) throw conflict(`"${st.name}" is listed twice`)
    seen.add(k)
  }
  const ids: string[] = []
  let makeDefault: string | undefined
  for (const st of input) {
    const rows = await liveSections(db, actor.householdId)
    const have = pickSection(rows, st.name)
    const row = have ?? (await createSection(db, actor, { name: st.name }))
    ids.push(row.id)
    if (st.default) makeDefault = row.id
  }
  if (makeDefault) await setDefaultSection(db, actor, makeDefault)
  await reorderSections(db, actor, ids)
  return listSections(db, actor)
}

// ---------------------------------------------------------------------------------------------------------------
// Assignments

export interface Assignments {
  byIngredient: Map<string, string>
  byName: Map<string, string>
}

/** Live assignments, only for sections that still exist. */
export async function loadAssignments(db: Db, householdId: string): Promise<Assignments> {
  const rows = await db
    .select()
    .from(s.sectionItems)
    .where(and(eq(s.sectionItems.householdId, householdId), isNull(s.sectionItems.deletedAt)))
    .orderBy(asc(s.sectionItems.createdAt))
  const byIngredient = new Map<string, string>()
  const byName = new Map<string, string>()
  for (const r of rows) {
    if (r.ingredientId) byIngredient.set(r.ingredientId, r.sectionId)
    byName.set(r.nameKey, r.sectionId)
  }
  return { byIngredient, byName }
}

/** The section an item is explicitly assigned to: by ingredient first, then by its normalized name. */
export function assignedSection(
  a: Assignments,
  item: { ingredientId?: string | null; name: string },
): string | undefined {
  return (
    (item.ingredientId ? a.byIngredient.get(item.ingredientId) : undefined) ??
    a.byName.get(nameKey(item.name))
  )
}

/**
 * Remembers where an item is bought: `sectionRef` a section id or name, or null to clear it (the item goes back to the
 * default section). The item is an ingredient (when there is one) and its name.
 */
export async function setItemSection(
  db: Db,
  actor: Actor,
  item: { ingredientId?: string | null; name: string },
  sectionRef: string | null,
) {
  const key = nameKey(item.name)
  if (!key) throw invalid('An item needs a name')
  const section = sectionRef === null ? null : await findSection(db, actor, sectionRef)
  const where = [eq(s.sectionItems.nameKey, key)]
  if (item.ingredientId) where.push(eq(s.sectionItems.ingredientId, item.ingredientId))
  const existing = await db
    .select()
    .from(s.sectionItems)
    .where(
      and(
        eq(s.sectionItems.householdId, actor.householdId),
        isNull(s.sectionItems.deletedAt),
        or(...where),
      ),
    )
  const now = Date.now()
  if (!section) {
    if (existing.length)
      await db
        .update(s.sectionItems)
        .set({ deletedAt: now })
        .where(
          inArray(
            s.sectionItems.id,
            existing.map((r) => r.id),
          ),
        )
    return
  }
  const [first, ...extra] = existing
  const stmts = []
  if (first)
    stmts.push(
      db
        .update(s.sectionItems)
        .set({
          sectionId: section.id,
          nameKey: key,
          ingredientId: item.ingredientId ?? first.ingredientId,
        })
        .where(eq(s.sectionItems.id, first.id)),
    )
  else
    stmts.push(
      db.insert(s.sectionItems).values({
        householdId: actor.householdId,
        sectionId: section.id,
        ingredientId: item.ingredientId ?? null,
        nameKey: key,
      }),
    )
  for (const r of extra)
    stmts.push(db.update(s.sectionItems).set({ deletedAt: now }).where(eq(s.sectionItems.id, r.id)))
  await db.batch(stmts as never)
}

/** What a shopping line key or name stands for, for assignment. */
export function itemOfName(catalog: Catalog, name: string) {
  const ing = catalog.find(name)
  return { ingredientId: ing?.id ?? null, name: ing?.name ?? name }
}
