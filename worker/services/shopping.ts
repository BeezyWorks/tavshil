import { todayIn } from '@beitecha/engine'
import {
  buildDiningBrief,
  buildPrepSchedule,
  buildShoppingList,
  formatQuantity,
  isPantryStaple,
  type Quantity,
  type ShoppingLine as CoreLine,
} from '@tavshil/core'
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'

import * as s from '../db/schema'
import { loadCatalog, nameKey } from './catalog'
import { clock, inChunks, invalid, notFound, type Actor, type Db } from './ctx'
import { householdLocation } from './households'
import { displayCategory } from './mappers'
import { buildContexts, settlePassedMeals } from './planning'
import { corePantry, mealsInRange, nextChametzCutoff, planMeals, type MealRow } from './plans'
import { getPrefs } from './prefs'
import { addDaysStr, firstTaskDates, prepInputs } from './prep'
import {
  assignedStore,
  findStore,
  itemOfName,
  listStores,
  loadAssignments,
  pickStore,
  setItemStore,
} from './stores'

// ---------------------------------------------------------------------------------------------------------------
// Shopping list (BRIEF §9): totals come from every meal with dishes minus pantry; order, checked state and manual
// lines are stored. Each line says which meals and dishes need it, how much each meal needs, when it is needed by
// (a thaw or marinade the day before moves it earlier) and whether it is a pantry staple.

export interface ShoppingInput {
  from?: string
  to?: string
  /** Only what these meals need: their own amounts, with the total across every meal alongside. */
  mealIds?: string[]
  /** Only this store's lines (id or name); the default store's view includes items with no store. */
  storeId?: string
}

export async function getShoppingList(db: Db, actor: Actor, input: ShoppingInput = {}) {
  const loc = await householdLocation(db, actor.householdId)
  await settlePassedMeals(db, actor.householdId, { loc })
  const today = todayIn(loc.timeZone)
  const from = input.from ?? today
  const to = input.to ?? addDaysStr(from, 30)
  const filter = input.mealIds?.length ? new Set(input.mealIds) : null
  let ranged: MealRow[] = await mealsInRange(db, actor.householdId, from, to)
  if (filter) {
    // A meal asked for by id counts even outside the range.
    const missing = [...filter].filter((id) => !ranged.some((m) => m.id === id))
    const extra = missing.length
      ? await inChunks(missing, (part) =>
          db
            .select()
            .from(s.meals)
            .where(
              and(
                inArray(s.meals.id, part),
                eq(s.meals.householdId, actor.householdId),
                isNull(s.meals.deletedAt),
              ),
            ),
        )
      : []
    if (extra.length !== missing.length) throw notFound('Meal')
    ranged = [...ranged, ...extra].sort(
      (a, b) => a.date.localeCompare(b.date) || (a.time ?? 0) - (b.time ?? 0),
    )
  }
  // Independent reads, in parallel: each one is a round trip to D1.
  const [plan, pantry, prefsAll, stored, catalog, storeList, assignments] = await Promise.all([
    planMeals(db, actor.householdId, ranged),
    corePantry(db, actor.householdId),
    getPrefs(db, actor),
    db
      .select()
      .from(s.shoppingList)
      .where(
        and(eq(s.shoppingList.householdId, actor.householdId), isNull(s.shoppingList.deletedAt)),
      )
      .orderBy(asc(s.shoppingList.position)),
    loadCatalog(db, actor.householdId),
    listStores(db, actor),
    loadAssignments(db, actor.householdId),
  ])
  const wanted = input.storeId ? pickStore(storeList, input.storeId) : undefined
  if (input.storeId && !wanted) throw notFound('Store')
  const defaultStore = storeList.find((st) => st.isDefault)?.id ?? null
  /** The store a line is bought at: its assignment, else the default; and whether it was assigned. */
  const storeOf = (item: { ingredientId?: string | null; name: string }) => {
    const assigned = assignedStore(assignments, item)
    return { storeId: assigned ?? defaultStore, storeAssigned: !!assigned }
  }
  const prep = prepInputs(ranged, plan, loc)
  const meals = prep.meals
  const { contexts } = await buildContexts(db, actor, meals, { loc })
  const prefs = prefsAll.display
  const cutoff = nextChametzCutoff(loc, today)

  // When each dish is first needed: its earliest prep task (a thaw the day before), else the meal's day.
  const firstTask = firstTaskDates(buildPrepSchedule({ location: loc, meals: prep.prepMeals }))
  const planned = plan.planned.map((p) => {
    const at = p.itemId ? firstTask.get(p.itemId) : undefined
    return at ? { ...p, neededBy: at } : p
  })
  const full = buildShoppingList(planned, { pantry, chametzCutoff: cutoff, prefs })
  const computed = filter
    ? buildShoppingList(
        planned.filter((p) => filter.has(p.mealId)),
        { pantry, chametzCutoff: cutoff, prefs },
      )
    : full
  const fullOf = new Map(full.map((l) => [l.ingredientId, l]))

  // Sourcing notes ("buy chalav Yisrael butter"), from each meal's dining brief.
  const sourcing = new Map<string, Set<string>>()
  for (const [mealId, ctx] of contexts) {
    if (filter && !filter.has(mealId)) continue
    for (const n of buildDiningBrief(ctx.input).sourcingNotes)
      for (const ing of n.ingredients) {
        const k = nameKey(ing)
        if (!sourcing.has(k)) sourcing.set(k, new Set())
        sourcing.get(k)!.add(n.text)
      }
  }

  const rowOf = new Map(stored.filter((r) => r.ingredientId).map((r) => [r.ingredientId!, r]))
  const mealById = new Map(meals.map((m) => [m.id, m]))
  const fmt = (q: Quantity, name: string, density: number | null) =>
    formatQuantity(q, prefs, { category: displayCategory(name), density }).text
  const amounts = (qs: Quantity[], name: string, density: number | null) =>
    qs.map((q) => ({ amount: q.amount, unit: q.unit, text: fmt(q, name, density) }))
  const joined = (qs: { text: string }[], unquantified: boolean) =>
    qs.length ? qs.map((q) => q.text).join(' + ') : unquantified ? 'as needed' : ''

  const lines = computed.map((l) => {
    const row = rowOf.get(l.ingredientId)
    const asked = row?.manual != null
    const ing = catalog.get(l.ingredientId)
    const density = ing?.densityGPerMl ?? null
    const all: CoreLine = fullOf.get(l.ingredientId) ?? l
    const perMeal = all.perMeal.map((pm) => {
      const meal = mealById.get(pm.mealId)
      const needed = amounts(pm.needed, l.name, density)
      return {
        mealId: pm.mealId,
        name: meal?.name ?? '',
        date: pm.mealDate,
        timeText: clock(meal?.time ?? null),
        dishes: pm.dishes.map((d) => d.title ?? '').filter(Boolean),
        itemIds: pm.dishes.map((d) => d.itemId ?? '').filter(Boolean),
        needed,
        amount: joined(needed, pm.unquantified),
        selected: !filter || filter.has(pm.mealId),
      }
    })
    const shared = !!filter && perMeal.some((m) => !m.selected)
    const totalNeeded = amounts(all.needed, l.name, density)
    return {
      key: `ing:${l.ingredientId}`,
      manual: false,
      ingredientId: l.ingredientId,
      name: l.name,
      display: l.display,
      toBuyDisplay: l.toBuyDisplay,
      needed: amounts(l.needed, l.name, density),
      have: amounts(l.have, l.name, density),
      toBuy: amounts(l.toBuy, l.name, density),
      // Someone asked for it by name (typed, the AI, Siri): it stays on the list even when use-soon covers the meals.
      covered: l.covered && !asked,
      asked,
      unquantified: l.unquantified,
      mealIds: l.mealIds,
      meals: perMeal,
      buyBy: l.buyBy as string | null,
      staple: ing?.staple ?? isPantryStaple(l.name),
      /** Set when filtered by meal and other meals need it too: the amount across every meal. */
      total: shared
        ? {
            needed: totalNeeded,
            text: joined(totalNeeded, all.unquantified),
            mealCount: perMeal.length,
          }
        : null,
      checked: row?.checked ?? false,
      note: row?.note ?? null,
      sourcingNotes: [...(sourcing.get(nameKey(l.name)) ?? [])],
      position: row?.position ?? null,
      ...storeOf({ ingredientId: l.ingredientId, name: l.name }),
    }
  })
  // Manual lines belong to no meal, so a list filtered by meal leaves them out.
  const computedIds = new Set(computed.map((l) => l.ingredientId))
  // A typed line that matched a catalog ingredient is stored against it (`manual` keeps what was typed). It shows on
  // its own only when no planned meal needs that ingredient; otherwise it merges into the computed line.
  const manual = filter
    ? []
    : stored
        .filter((r) => !r.ingredientId || (r.manual !== null && !computedIds.has(r.ingredientId)))
        .map((r) => {
          const ing = r.ingredientId ? catalog.get(r.ingredientId) : undefined
          const text = ing?.name ?? r.manual ?? ''
          return {
            key: r.ingredientId ? `ing:${r.ingredientId}` : `manual:${r.id}`,
            manual: true,
            ingredientId: r.ingredientId,
            name: text,
            display: text,
            toBuyDisplay: text,
            needed: [],
            have: [],
            toBuy: [],
            covered: false,
            asked: true,
            unquantified: true,
            mealIds: [] as string[],
            meals: [] as (typeof lines)[number]['meals'],
            buyBy: null as string | null,
            staple: false,
            total: null,
            checked: r.checked,
            note: r.note,
            sourcingNotes: [] as string[],
            position: r.position,
            ...storeOf({ ingredientId: r.ingredientId, name: text }),
          }
        })
  const everything = [...lines, ...manual]
  // Ordered lines first (by stored position), then new ones in the order the meals need them.
  everything.sort((a, b) => {
    if (a.position !== null && b.position !== null) return a.position - b.position
    if (a.position !== null) return -1
    if (b.position !== null) return 1
    return 0
  })
  const toBuy = (l: (typeof everything)[number]) =>
    !l.checked && (l.manual || l.asked || l.toBuy.length > 0 || l.unquantified)
  const stores = storeList.map((st) => ({
    ...st,
    count: everything.filter((l) => l.storeId === st.id && toBuy(l)).length,
  }))
  const all = wanted ? everything.filter((l) => l.storeId === wanted.id) : everything
  const shown = filter ? meals.filter((m) => filter.has(m.id)) : meals
  return {
    from,
    to,
    mealIds: filter ? [...filter] : null,
    mealCount: shown.length,
    /** The meals with dishes this list draws on (for filter chips). */
    meals: meals.map((m) => ({
      id: m.id,
      name: m.name,
      date: m.date,
      time: m.time,
      timeText: clock(m.time),
      slot: m.slot,
    })),
    lines: all,
    /** Where the household shops, in order, with how many lines are still to buy at each. Empty: no stores set up. */
    stores,
    storeId: wanted?.id ?? null,
    buyCount: all.filter(toBuy).length,
    note: shown.length
      ? 'Totals are what the planned meals need minus unexpired use-soon items.'
      : 'No meals with dishes in this range, so there is nothing to buy yet. Add dishes to a meal first.',
  }
}

export interface ShoppingUpdate {
  check?: { key: string; checked: boolean }[]
  /** Line keys in the order they should appear. */
  order?: string[]
  /**
   * Lines to add. Text that matches a catalog ingredient (name or alias) is attached to it, so it merges with the
   * planned line for that ingredient. Adding what an unchecked line already says is a no-op. `store` (id or name)
   * remembers where that item is bought.
   */
  addManual?: (string | { text: string; note?: string; store?: string | null })[]
  /** Remember (or, with store null, forget) where an item is bought: a line `key`, or a `name`. */
  assign?: { key?: string; name?: string; store: string | null }[]
  removeKeys?: string[]
  notes?: { key: string; note: string | null }[]
  uncheckAll?: boolean
}

export async function updateShoppingList(db: Db, actor: Actor, input: ShoppingUpdate) {
  await applyShoppingUpdate(db, actor, input)
  return getShoppingList(db, actor)
}

/** The edits of `updateShoppingList` without building the list; `added` is the line key each `addManual` became. */
export async function applyShoppingUpdate(db: Db, actor: Actor, input: ShoppingUpdate) {
  const added: string[] = []
  const [stored, catalog] = await Promise.all([
    db
      .select()
      .from(s.shoppingList)
      .where(
        and(eq(s.shoppingList.householdId, actor.householdId), isNull(s.shoppingList.deletedAt)),
      ),
    loadCatalog(db, actor.householdId),
  ])
  let nextPos = stored.reduce((n, r) => Math.max(n, r.position + 1), 0)
  const byKey = new Map<string, (typeof stored)[number]>()
  for (const r of stored) byKey.set(r.ingredientId ? `ing:${r.ingredientId}` : `manual:${r.id}`, r)

  async function row(key: string) {
    const have = byKey.get(key)
    if (have) return have
    const m = /^ing:(.+)$/.exec(key)
    if (!m || !catalog.get(m[1])) throw notFound(`Shopping line ${key}`)
    const [created] = await db
      .insert(s.shoppingList)
      .values({ householdId: actor.householdId, ingredientId: m[1], position: nextPos++ })
      .returning()
    byKey.set(key, created)
    return created
  }

  for (const t of input.addManual ?? []) {
    const text = (typeof t === 'string' ? t : t.text).trim().replace(/\s+/g, ' ')
    if (!text) throw invalid('A manual line needs text')
    const note = typeof t === 'string' ? null : (t.note ?? null)
    const store = typeof t === 'string' ? undefined : t.store
    const ing = catalog.find(text)
    if (store) await findStore(db, actor, store)
    if (ing) {
      const key = `ing:${ing.id}`
      added.push(key)
      const have = byKey.get(key)
      if (!have) {
        const [created] = await db
          .insert(s.shoppingList)
          .values({
            householdId: actor.householdId,
            ingredientId: ing.id,
            position: nextPos++,
            manual: text,
            note,
          })
          .returning()
        byKey.set(key, created)
      } else if (have.checked || have.manual === null) {
        // Bought already (needed again) or only a tick/order row (now asked for): an added line, unchecked.
        const [updated] = await db
          .update(s.shoppingList)
          .set({ checked: false, manual: text, ...(note !== null && { note }) })
          .where(eq(s.shoppingList.id, have.id))
          .returning()
        byKey.set(key, updated)
      }
    } else {
      const k = nameKey(text)
      const dup = [...byKey.entries()].find(
        ([, r]) => !r.ingredientId && !r.checked && nameKey(r.manual ?? '') === k,
      )
      if (dup) added.push(dup[0])
      else {
        const [created] = await db
          .insert(s.shoppingList)
          .values({ householdId: actor.householdId, position: nextPos++, manual: text, note })
          .returning()
        byKey.set(`manual:${created.id}`, created)
        added.push(`manual:${created.id}`)
      }
    }
    if (store)
      await setItemStore(db, actor, { ingredientId: ing?.id, name: ing?.name ?? text }, store)
  }
  for (const a of input.assign ?? []) {
    let item: { ingredientId?: string | null; name: string } | undefined
    if (a.key) {
      const m = /^ing:(.+)$/.exec(a.key)
      const ing = m ? catalog.get(m[1]) : undefined
      if (ing) item = { ingredientId: ing.id, name: ing.name }
      else {
        const r = byKey.get(a.key)
        if (r?.manual) item = itemOfName(catalog, r.manual)
      }
      if (!item) throw notFound(`Shopping line ${a.key}`)
    } else if (a.name?.trim()) item = itemOfName(catalog, a.name.trim())
    else throw invalid('Give the line key or the name of the item')
    await setItemStore(db, actor, item, a.store)
  }
  for (const c of input.check ?? [])
    await db
      .update(s.shoppingList)
      .set({ checked: c.checked })
      .where(eq(s.shoppingList.id, (await row(c.key)).id))
  for (const n of input.notes ?? [])
    await db
      .update(s.shoppingList)
      .set({ note: n.note })
      .where(eq(s.shoppingList.id, (await row(n.key)).id))
  if (input.uncheckAll)
    await db
      .update(s.shoppingList)
      .set({ checked: false })
      .where(
        and(eq(s.shoppingList.householdId, actor.householdId), isNull(s.shoppingList.deletedAt)),
      )
  if (input.order) {
    const stmts = []
    for (let i = 0; i < input.order.length; i++) {
      const r = await row(input.order[i])
      stmts.push(db.update(s.shoppingList).set({ position: i }).where(eq(s.shoppingList.id, r.id)))
    }
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50) as never)
  }
  for (const k of input.removeKeys ?? []) {
    const r = byKey.get(k)
    if (r)
      await db
        .update(s.shoppingList)
        .set({ deletedAt: Date.now() })
        .where(eq(s.shoppingList.id, r.id))
  }
  return { added }
}
