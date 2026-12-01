import type { ISODate } from '@/lib/api/types'
import { addDays, dayNum, weekday, weekdayEnglish } from '@/lib/dates'

/** A meal a list can be narrowed to (Shopping, To do). */
export interface ScopeMeal {
  mealId: string
  name: string
  date?: ISODate
}

/** A quick way to pick meals: one tap for "what's for tonight" or "Shabbat". */
export interface MealPreset {
  key: string
  label: string
  mealIds: string[]
}

/**
 * The quick picks, by the household's date. Only those that match something to buy, and none that
 * repeat another (on Shabbat day "Today" and "This Shabbat" are not both worth a tap).
 */
export function mealPresets(meals: ScopeMeal[], today: ISODate | undefined): MealPreset[] {
  if (!today || meals.length === 0) return []
  const upto = (n: number) =>
    meals.filter((m) => !!m.date && m.date >= today && m.date <= addDays(today, n))
  // The first Saturday on or after today, and the Friday before it.
  const sat = addDays(today, (6 - weekday(today) + 7) % 7)
  const fri = addDays(sat, -1)
  const candidates: MealPreset[] = [
    {
      key: 'today',
      label: 'Today',
      mealIds: meals.filter((m) => !!m.date && m.date <= today).map((m) => m.mealId),
    },
    { key: 'soon', label: 'Next 3 days', mealIds: upto(2).map((m) => m.mealId) },
    {
      key: 'shabbat',
      label: 'This Shabbat',
      mealIds: meals
        .filter((m) => !!m.date && m.date >= fri && m.date <= sat && m.date >= today)
        .map((m) => m.mealId),
    },
  ]
  const seen = new Set<string>()
  return candidates.filter((p) => {
    const id = [...p.mealIds].sort().join()
    if (!p.mealIds.length || seen.has(id)) return false
    seen.add(id)
    return true
  })
}

/** Same set of ids, in any order. */
export const sameIds = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((x) => b.includes(x))

/** "Mon · Dinner": the day first, so two "Dinner"s tell apart. */
export const mealLabel = (m: ScopeMeal): string =>
  m.date ? `${weekdayEnglish(m.date, true)} · ${m.name}` : m.name

/** What the "Shopping for" button says: Everything, a preset's name, the one meal, or a count. */
export function scopeLabel(selected: string[], meals: ScopeMeal[], presets: MealPreset[]): string {
  if (!selected.length) return 'Everything'
  const preset = presets.find((p) => sameIds(p.mealIds, selected))
  if (preset) return preset.label
  const picked = meals.filter((m) => selected.includes(m.mealId))
  if (picked.length === 1) return mealLabel(picked[0])
  return `${picked.length} meals`
}

/** The meals under one heading per day, in date order; any with no day come last. */
export function mealsByDay<M extends ScopeMeal>(
  meals: M[],
): { date: ISODate | undefined; title: string; meals: M[] }[] {
  const out: { date: ISODate | undefined; title: string; meals: M[] }[] = []
  for (const m of meals.filter((x) => x.date)) {
    const last = out[out.length - 1]
    if (last && last.date === m.date) last.meals.push(m)
    else
      out.push({
        date: m.date,
        title: `${weekdayEnglish(m.date!)} ${dayNum(m.date!)}`,
        meals: [m],
      })
  }
  const loose = meals.filter((x) => !x.date)
  if (loose.length) out.push({ date: undefined, title: 'Not scheduled', meals: loose })
  return out
}

// ---- Picks that expire ----

/**
 * How long a filter is remembered. Long enough to put the phone in a pocket (or leave the app for a
 * while mid-shop); short enough that tomorrow's list does not open on yesterday's trip.
 */
export const PICKS_TTL_MS = 3 * 60 * 60 * 1000

/** Read what was stored: the ids while fresh, none once stale or unreadable. */
export function readPicks(raw: string | null, now: number): string[] {
  try {
    const v = JSON.parse(raw ?? 'null')
    if (!v || !Array.isArray(v.ids) || typeof v.at !== 'number') return []
    if (now - v.at > PICKS_TTL_MS) return []
    return v.ids.filter((x: unknown): x is string => typeof x === 'string')
  } catch {
    return []
  }
}

/** What to store for a pick; nothing to remember when it is everything. */
export const packPicks = (ids: string[], now: number): string | null =>
  ids.length ? JSON.stringify({ ids, at: now }) : null
