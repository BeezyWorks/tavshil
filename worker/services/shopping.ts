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
import { Catalog, loadCatalog, nameKey } from './catalog'
import { batch, clock, inChunks, invalid, notFound, type Actor, type Db } from './ctx'
import { householdLocation } from './households'
import { displayCategory } from './mappers'
import { buildContexts, settlePassedMeals } from './planning'
import { corePantry, mealsInRange, nextChametzCutoff, planMeals, type MealRow } from './plans'
import { getPrefs } from './prefs'
import { addDaysStr, firstTaskDates, prepInputs } from './prep'
import {
  assignedSection,
  findSection,
  itemOfName,
  listSections,
  loadAssignments,
  noSuchSection,
  pickSection,
  setItemSection,
} from './sections'

// ---------------------------------------------------------------------------------------------------------------
// Shopping list (BRIEF §9): totals come from every meal with dishes minus pantry; order, checked state and manual
// lines are stored. Each line says which meals and dishes need it, how much each meal needs, when it is needed by
// (a thaw or marinade the day before moves it earlier) and whether it is a pantry staple.

export interface ShoppingInput {
  from?: string
  to?: string
  /** Only what these meals need: their own amounts, with the total across every meal alongside. */
  mealIds?: string[]
  /** Only this section's lines (id or name), as the list shows them (a line moved for this trip counts where it is now). */
  sectionId?: string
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
  const [plan, pantry, prefsAll, stored, catalog, sectionList, assignments] = await Promise.all([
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
    listSections(db, actor),
    loadAssignments(db, actor.householdId),
  ])
  const wanted = input.sectionId ? pickSection(sectionList, input.sectionId) : undefined
  if (input.sectionId && !wanted) throw noSuchSection(sectionList, input.sectionId)
  const defaultSection = sectionList.find((st) => st.isDefault)?.id ?? null
  const live = new Set(sectionList.map((st) => st.id))
  /**
   * The section a line shows in: moved there for this trip, else the item's remembered section, else the default
   * (null with none). `sectionAssigned`: the item has a remembered section; `sectionOnce`: moved for this trip.
   */
  const sectionOf = (
    item: { ingredientId?: string | null; name: string },
    once: string | null | undefined,
  ) => {
    const assigned = assignedSection(assignments, item)
    const moved = once && live.has(once) ? once : null
    return {
      sectionId: moved ?? assigned ?? defaultSection,
      sectionAssigned: !!assigned,
      sectionOnce: !!moved,
    }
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
      ...sectionOf({ ingredientId: l.ingredientId, name: l.name }, row?.sectionId),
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
            ...sectionOf({ ingredientId: r.ingredientId, name: text }, r.sectionId),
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
  const sections = sectionList.map((st) => ({
    ...st,
    count: everything.filter((l) => l.sectionId === st.id && toBuy(l)).length,
  }))
  const all = wanted ? everything.filter((l) => l.sectionId === wanted.id) : everything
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
    /** Where the household shops, in order, with how many lines are still to buy at each. Empty: no sections set up. */
    sections,
    sectionId: wanted?.id ?? null,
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
   * planned line for that ingredient. Adding what an unchecked line already says is a no-op. `section` (id or name)
   * remembers where that item is bought.
   */
  addManual?: (string | { text: string; note?: string; section?: string | null })[]
  /**
   * Remember (or, with section null, forget) where an item is bought, from now on: a line `key`, or a `name` (works for
   * items not on the list). Given by key, it also undoes a move of that line.
   */
  assign?: { key?: string; name?: string; section: string | null }[]
  /**
   * Buy a line in another section this time only, leaving the item's remembered section alone. `section` null puts it
   * back where it belongs. It holds until the line is needed again (re-added, or everything unchecked).
   */
  move?: { key: string; section: string | null }[]
  removeKeys?: string[]
  notes?: { key: string; note: string | null }[]
  uncheckAll?: boolean
}

export async function updateShoppingList(db: Db, actor: Actor, input: ShoppingUpdate) {
  await applyShoppingUpdate(db, actor, input)
  return getShoppingList(db, actor)
}

/** The catalog for an update that only ticks, orders or annotates: loaded just if a line has no stored row yet. */
async function catalogFor(
  db: Db,
  actor: Actor,
  input: ShoppingUpdate,
  stored: { ingredientId: string | null }[],
) {
  const have = new Set(stored.map((r) => `ing:${r.ingredientId}`))
  const keys = [
    ...(input.check ?? []).map((c) => c.key),
    ...(input.notes ?? []).map((n) => n.key),
    ...(input.order ?? []),
  ]
  return keys.some((k) => k.startsWith('ing:') && !have.has(k))
    ? loadCatalog(db, actor.householdId)
    : new Catalog([], actor.householdId)
}

/** The edits of `updateShoppingList` without building the list; `added` is the line key each `addManual` became. */
export async function applyShoppingUpdate(db: Db, actor: Actor, input: ShoppingUpdate) {
  const added: string[] = []
  // The catalog is every ingredient there is; ticking or reordering lines already stored does not need it.
  const needsCatalog = !!(input.addManual?.length || input.assign?.length || input.move?.length)
  const [stored, loaded] = await Promise.all([
    db
      .select()
      .from(s.shoppingList)
      .where(
        and(eq(s.shoppingList.householdId, actor.householdId), isNull(s.shoppingList.deletedAt)),
      ),
    needsCatalog ? loadCatalog(db, actor.householdId) : null,
  ])
  const catalog = loaded ?? (await catalogFor(db, actor, input, stored))
  // Every section named must exist before anything changes, so one misspelling does not leave half a batch applied.
  const refs = [
    ...(input.assign ?? []).map((a) => a.section),
    ...(input.addManual ?? []).map((t) => (typeof t === 'string' ? null : t.section)),
    ...(input.move ?? []).map((m) => m.section),
  ].filter((r): r is string => !!r)
  const sectionRows = refs.length ? await listSections(db, actor) : []
  for (const r of refs) if (!pickSection(sectionRows, r)) throw noSuchSection(sectionRows, r)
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
    const section = typeof t === 'string' ? undefined : t.section
    const ing = catalog.find(text)
    if (section) await findSection(db, actor, section)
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
          .set({ checked: false, manual: text, sectionId: null, ...(note !== null && { note }) })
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
    if (section)
      await setItemSection(db, actor, { ingredientId: ing?.id, name: ing?.name ?? text }, section)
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
    await setItemSection(db, actor, item, a.section)
    const r = a.key ? byKey.get(a.key) : undefined
    if (r?.sectionId)
      await db.update(s.shoppingList).set({ sectionId: null }).where(eq(s.shoppingList.id, r.id))
  }
  if (input.move?.length) {
    const assignments = await loadAssignments(db, actor.householdId)
    const fallback = sectionRows.find((st) => st.isDefault)?.id ?? null
    for (const m of input.move) {
      const r = await row(m.key)
      const to = m.section === null ? null : pickSection(sectionRows, m.section)!.id
      const ing = r.ingredientId ? catalog.get(r.ingredientId) : undefined
      const item = ing
        ? { ingredientId: ing.id, name: ing.name }
        : itemOfName(catalog, r.manual ?? '')
      // Moved to where it would go anyway: nothing to remember.
      const home = assignedSection(assignments, item) ?? fallback
      await db
        .update(s.shoppingList)
        .set({ sectionId: to === home ? null : to })
        .where(eq(s.shoppingList.id, r.id))
    }
  }
  const checks = []
  for (const c of input.check ?? [])
    checks.push(
      db
        .update(s.shoppingList)
        .set({ checked: c.checked })
        .where(eq(s.shoppingList.id, (await row(c.key)).id)),
    )
  await batch(db, checks)
  for (const n of input.notes ?? [])
    await db
      .update(s.shoppingList)
      .set({ note: n.note })
      .where(eq(s.shoppingList.id, (await row(n.key)).id))
  if (input.uncheckAll)
    await db
      .update(s.shoppingList)
      .set({ checked: false, sectionId: null })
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
