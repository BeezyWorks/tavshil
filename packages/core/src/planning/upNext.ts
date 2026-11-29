import { weekdayName } from './time'
import type { DateString, Minutes } from './types'

/** What the "next meal we cook" rule needs to know about a meal. */
export interface UpNextCandidate {
  id: string | null
  virtual: boolean
  date: DateString
  /** Minutes past midnight, or null when the meal has no time. */
  time: Minutes | null
  guestOf: string | null
  dishCount: number
}

/**
 * The first meal from now on that we cook (not one we are guests at, not a default meal that was never created) and
 * that has at least one dish. Meals on today with no time still count; so do meals at or after `nowMin`. Mirrors the
 * home-screen widget's `nextMeal`.
 */
export function pickUpNext<T extends UpNextCandidate>(
  meals: readonly T[],
  today: DateString,
  nowMin: Minutes | null,
): T | null {
  const sorted = meals
    .filter((m) => !m.virtual && m.id && !m.guestOf && m.dishCount > 0)
    .sort((a, b) =>
      a.date === b.date ? (a.time ?? 24 * 60) - (b.time ?? 24 * 60) : a.date < b.date ? -1 : 1,
    )
  return (
    sorted.find((m) => {
      if (m.date !== today) return m.date > today
      return m.time === null || nowMin === null || m.time >= nowMin
    }) ?? null
  )
}

/** `Friday dinner`, `Sunday lunch`: the weekday and the slot's own name, lowercased. */
export function upNextLabel(date: DateString, slotName: string): string {
  return `${weekdayName(date)} ${slotName.toLowerCase()}`
}
