// "Up next": the next meal the household cooks. The rule mirrors the home-screen widget (`pickUpNext` in core); the
// time is the household's own, never the server's.

import { nowMinutesIn, todayIn } from '@beitecha/engine'
import { pickUpNext, upNextLabel } from '@tavshil/core'

import { type Actor, type Db } from './ctx'
import { getPlan, type MealCard } from './hosting'
import { householdLocation } from './households'
import { getPrepSchedule } from './prep'

const HORIZON_DAYS = 14

const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)

/** The main dish of a meal: the main course, else the first dish. */
const mainDish = (meal: MealCard) =>
  meal.dishes.find((d) => d.course === 'main') ?? meal.dishes[0] ?? null

/** Today's prep for the home-screen widget: not-done first (then by time), at most ten, with how many are left. */
async function todaysPrep(db: Db, actor: Actor, today: string) {
  const sched = await getPrepSchedule(db, actor, { from: today, to: today })
  const tasks = sched.days
    .filter((d) => d.date === today)
    .flatMap((d) => d.tasks)
    .sort((a, b) => a.start - b.start)
    .map((t) => ({
      key: t.key,
      /** Minutes past midnight. */
      start: t.start,
      text: t.dish && !t.label.includes(t.dish) ? `${t.label} (${t.dish})` : t.label,
      sub: [t.kind === 'passive' ? 'Hands-off' : '', t.mealLabel ?? ''].filter(Boolean).join(' · '),
      done: t.done,
      ...(t.kind === 'active' && t.versionId ? { versionId: t.versionId } : {}),
    }))
  return {
    left: tasks.filter((t) => !t.done).length,
    tasks: [...tasks.filter((t) => !t.done), ...tasks.filter((t) => t.done)].slice(0, 10),
  }
}

export async function getUpNext(db: Db, actor: Actor, input: { now?: Date } = {}) {
  const loc = await householdLocation(db, actor.householdId)
  const now = input.now ?? new Date()
  const today = todayIn(loc.timeZone, now)
  const nowMin = nowMinutesIn(loc.timeZone, now)

  const plan = await getPlan(db, actor, { from: today, to: addDays(today, HORIZON_DAYS - 1) })
  const byId = new Map<string, MealCard>()
  const add = (m: MealCard | null | undefined) => {
    if (m?.id && !byId.has(m.id)) byId.set(m.id, m)
  }
  for (const day of plan.days) {
    day.meals.forEach(add)
    add(day.eve?.meal)
  }
  for (const run of plan.runs) for (const hd of run.holyDays) hd.meals.forEach(add)

  const prep = await todaysPrep(db, actor, today)

  const meal = pickUpNext(
    [...byId.values()].map((m) => Object.assign(m, { dishCount: m.dishes.length })),
    today,
    nowMin,
  )
  if (!meal) return { today, meal: null, prep }

  const main = mainDish(meal)
  const mealPrep = await getPrepSchedule(db, actor, {
    from: meal.date,
    to: meal.date,
    mealIds: [meal.id!],
  })
  const starts = mealPrep.days
    .filter((d) => d.date === meal.date)
    .flatMap((d) => d.tasks)
    .filter((t) => t.mealId === meal.id && !t.done)
  const first = starts.reduce<(typeof starts)[number] | null>(
    (best, t) => (!best || t.start < best.start ? t : best),
    null,
  )
  const slot = meal.runKey ? meal.name : meal.slotLabel || meal.name
  const total = meal.headcount?.total

  return {
    today,
    prep,
    meal: {
      id: meal.id!,
      date: meal.date,
      time: meal.time,
      timeText: meal.timeText,
      label: meal.runKey ? meal.name : upNextLabel(meal.date, slot),
      title: main?.title || meal.name,
      ...(main ? { mainDish: { title: main.title, versionId: main.versionId ?? undefined } } : {}),
      ...(first?.startText ? { startAt: first.startText } : {}),
      ...(total ? { people: total } : {}),
    },
  }
}
