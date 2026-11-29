import { and, asc, eq, inArray, isNull, or } from 'drizzle-orm'

import * as s from '../db/schema'
import { nameKey, type Catalog } from './catalog'
import { conflict, invalid, notFound, type Actor, type Db } from './ctx'

// ---------------------------------------------------------------------------------------------------------------
// Stores (BRIEF §9): the places a household shops. Optional; with none the shopping list is one list. A store is
// remembered per item (carrots -> Costco), not per line, so it holds whether the carrots come from a planned recipe or
// were typed in. Items with no store fall to the household's default store. All of it is code, not judgment.

type StoreRow = typeof s.stores.$inferSelect

export const storeView = (r: StoreRow) => ({
  id: r.id,
  name: r.name,
  position: r.position,
  isDefault: r.isDefault,
})

const liveStores = (db: Db, householdId: string) =>
  db
    .select()
    .from(s.stores)
    .where(and(eq(s.stores.householdId, householdId), isNull(s.stores.deletedAt)))
    .orderBy(asc(s.stores.position), asc(s.stores.createdAt))

export async function listStores(db: Db, actor: Actor) {
  return (await liveStores(db, actor.householdId)).map(storeView)
}

const clean = (name: string) => name.trim().replace(/\s+/g, ' ')

/** Names compare case-insensitively with curly and straight apostrophes alike ("Trader Joe’s"). */
const storeKey = (name: string) => nameKey(name.replace(/[’‘]/g, "'"))

/** A store by id or name. */
export function pickStore<T extends { id: string; name: string }>(
  rows: T[],
  ref: string,
): T | undefined {
  const k = storeKey(ref)
  return rows.find((r) => r.id === ref) ?? rows.find((r) => storeKey(r.name) === k)
}

export async function findStore(db: Db, actor: Actor, ref: string): Promise<StoreRow> {
  const found = pickStore(await liveStores(db, actor.householdId), ref)
  if (!found) throw notFound('Store')
  return found
}

/** Rewrites positions 0..n-1 in the order given (the rest follow) and keeps exactly one default. */
async function settle(db: Db, householdId: string, order?: string[]) {
  const rows = await liveStores(db, householdId)
  if (!rows.length) return []
  const rank = new Map((order ?? []).map((id, i) => [id, i]))
  const sorted = [...rows].sort(
    (a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9) || a.position - b.position,
  )
  const defaults = sorted.filter((r) => r.isDefault)
  const keep = defaults[0]?.id ?? sorted[0].id
  const stmts = sorted
    .map((r, i) => ({ r, i }))
    .filter(({ r, i }) => r.position !== i || r.isDefault !== (r.id === keep))
    .map(({ r, i }) =>
      db
        .update(s.stores)
        .set({ position: i, isDefault: r.id === keep })
        .where(eq(s.stores.id, r.id)),
    )
  if (stmts.length) await db.batch(stmts as never)
  return liveStores(db, householdId)
}

export async function createStore(
  db: Db,
  actor: Actor,
  input: { name: string; default?: boolean },
) {
  const name = clean(input.name)
  if (!name) throw invalid('A store needs a name')
  const rows = await liveStores(db, actor.householdId)
  if (pickStore(rows, name)) throw conflict(`There is already a store called "${name}"`)
  const [created] = await db
    .insert(s.stores)
    .values({
      householdId: actor.householdId,
      name,
      position: rows.length,
      // The first store is the default; so is any store asked to be.
      isDefault: rows.length === 0 || !!input.default,
    })
    .returning()
  if (input.default && rows.some((r) => r.isDefault))
    await db
      .update(s.stores)
      .set({ isDefault: false })
      .where(
        and(
          eq(s.stores.householdId, actor.householdId),
          isNull(s.stores.deletedAt),
          eq(s.stores.isDefault, true),
          // Not the one just made.
          or(...rows.map((r) => eq(s.stores.id, r.id))),
        ),
      )
  return storeView(created)
}

export async function renameStore(db: Db, actor: Actor, ref: string, name: string) {
  const store = await findStore(db, actor, ref)
  const next = clean(name)
  if (!next) throw invalid('A store needs a name')
  const rows = await liveStores(db, actor.householdId)
  const clash = pickStore(
    rows.filter((r) => r.id !== store.id),
    next,
  )
  if (clash) throw conflict(`There is already a store called "${next}"`)
  const [row] = await db
    .update(s.stores)
    .set({ name: next })
    .where(eq(s.stores.id, store.id))
    .returning()
  return storeView(row)
}

/** Stores in the order given (ids or names); any left out keep their order after them. */
export async function reorderStores(db: Db, actor: Actor, refs: string[]) {
  const rows = await liveStores(db, actor.householdId)
  const ids = refs.map((r) => {
    const f = pickStore(rows, r)
    if (!f) throw notFound(`Store "${r}"`)
    return f.id
  })
  return (await settle(db, actor.householdId, ids)).map(storeView)
}

export async function setDefaultStore(db: Db, actor: Actor, ref: string) {
  const store = await findStore(db, actor, ref)
  const rows = await liveStores(db, actor.householdId)
  const stmts = rows
    .filter((r) => r.isDefault !== (r.id === store.id))
    .map((r) =>
      db
        .update(s.stores)
        .set({ isDefault: r.id === store.id })
        .where(eq(s.stores.id, r.id)),
    )
  if (stmts.length) await db.batch(stmts as never)
  return listStores(db, actor)
}

/** Deletes a store and clears its assignments: those items go back to the default store. */
export async function deleteStore(db: Db, actor: Actor, ref: string) {
  const store = await findStore(db, actor, ref)
  const now = Date.now()
  await db.batch([
    db.update(s.storeItems).set({ deletedAt: now }).where(eq(s.storeItems.storeId, store.id)),
    db.update(s.stores).set({ deletedAt: now, isDefault: false }).where(eq(s.stores.id, store.id)),
  ])
  // The default moves to the first store left.
  await settle(db, actor.householdId)
  return { deleted: true, stores: await listStores(db, actor) }
}

/**
 * "Set up my stores: Schnucks (default), Costco, Trader Joe's": creates the ones that do not exist, keeps the ones that
 * do (matched by name) and puts them in this order. Stores not listed are left as they are, after these.
 */
export async function setUpStores(
  db: Db,
  actor: Actor,
  input: { name: string; default?: boolean }[],
) {
  const seen = new Set<string>()
  for (const st of input) {
    const k = storeKey(clean(st.name))
    if (!k) throw invalid('A store needs a name')
    if (seen.has(k)) throw conflict(`"${st.name}" is listed twice`)
    seen.add(k)
  }
  const ids: string[] = []
  let makeDefault: string | undefined
  for (const st of input) {
    const rows = await liveStores(db, actor.householdId)
    const have = pickStore(rows, st.name)
    const row = have ?? (await createStore(db, actor, { name: st.name }))
    ids.push(row.id)
    if (st.default) makeDefault = row.id
  }
  if (makeDefault) await setDefaultStore(db, actor, makeDefault)
  await reorderStores(db, actor, ids)
  return listStores(db, actor)
}

// ---------------------------------------------------------------------------------------------------------------
// Assignments

export interface Assignments {
  byIngredient: Map<string, string>
  byName: Map<string, string>
}

/** Live assignments, only for stores that still exist. */
export async function loadAssignments(db: Db, householdId: string): Promise<Assignments> {
  const rows = await db
    .select()
    .from(s.storeItems)
    .where(and(eq(s.storeItems.householdId, householdId), isNull(s.storeItems.deletedAt)))
    .orderBy(asc(s.storeItems.createdAt))
  const byIngredient = new Map<string, string>()
  const byName = new Map<string, string>()
  for (const r of rows) {
    if (r.ingredientId) byIngredient.set(r.ingredientId, r.storeId)
    byName.set(r.nameKey, r.storeId)
  }
  return { byIngredient, byName }
}

/** The store an item is explicitly assigned to: by ingredient first, then by its normalized name. */
export function assignedStore(
  a: Assignments,
  item: { ingredientId?: string | null; name: string },
): string | undefined {
  return (
    (item.ingredientId ? a.byIngredient.get(item.ingredientId) : undefined) ??
    a.byName.get(nameKey(item.name))
  )
}

/**
 * Remembers where an item is bought: `storeRef` a store id or name, or null to clear it (the item goes back to the
 * default store). The item is an ingredient (when there is one) and its name.
 */
export async function setItemStore(
  db: Db,
  actor: Actor,
  item: { ingredientId?: string | null; name: string },
  storeRef: string | null,
) {
  const key = nameKey(item.name)
  if (!key) throw invalid('An item needs a name')
  const store = storeRef === null ? null : await findStore(db, actor, storeRef)
  const where = [eq(s.storeItems.nameKey, key)]
  if (item.ingredientId) where.push(eq(s.storeItems.ingredientId, item.ingredientId))
  const existing = await db
    .select()
    .from(s.storeItems)
    .where(
      and(
        eq(s.storeItems.householdId, actor.householdId),
        isNull(s.storeItems.deletedAt),
        or(...where),
      ),
    )
  const now = Date.now()
  if (!store) {
    if (existing.length)
      await db
        .update(s.storeItems)
        .set({ deletedAt: now })
        .where(
          inArray(
            s.storeItems.id,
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
        .update(s.storeItems)
        .set({
          storeId: store.id,
          nameKey: key,
          ingredientId: item.ingredientId ?? first.ingredientId,
        })
        .where(eq(s.storeItems.id, first.id)),
    )
  else
    stmts.push(
      db.insert(s.storeItems).values({
        householdId: actor.householdId,
        storeId: store.id,
        ingredientId: item.ingredientId ?? null,
        nameKey: key,
      }),
    )
  for (const r of extra)
    stmts.push(db.update(s.storeItems).set({ deletedAt: now }).where(eq(s.storeItems.id, r.id)))
  await db.batch(stmts as never)
}

/** What a shopping line key or name stands for, for assignment. */
export function itemOfName(catalog: Catalog, name: string) {
  const ing = catalog.find(name)
  return { ingredientId: ing?.id ?? null, name: ing?.name ?? name }
}
