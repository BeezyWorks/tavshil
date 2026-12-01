import { describe, expect, it } from 'vitest'

import {
  mealPresets,
  packPicks,
  PICKS_TTL_MS,
  readPicks,
  scopeLabel,
  type ScopeMeal,
} from './mealScope'

describe('meal scope', () => {
  // 2026-12-02 is a Wednesday; its Shabbat is Fri 4 and Sat 5.
  const today = '2026-12-02'
  const meal = (mealId: string, date: string, name = 'Dinner'): ScopeMeal => ({
    mealId,
    name,
    date,
  })
  const meals = [
    meal('a', '2026-12-02'),
    meal('b', '2026-12-03'),
    meal('c', '2026-12-04', 'Leil Shabbat'),
    meal('d', '2026-12-05', 'Shabbat lunch'),
    meal('e', '2026-12-09'),
  ]

  it('offers today, the next three days and this Shabbat', () => {
    const p = mealPresets(meals, today)
    expect(p.map((x) => x.label)).toEqual(['Today', 'Next 3 days', 'This Shabbat'])
    expect(p[1].mealIds).toEqual(['a', 'b', 'c'])
    expect(p[2].mealIds).toEqual(['c', 'd'])
  })

  it('drops a quick pick that repeats another', () => {
    const p = mealPresets([meal('a', '2026-12-02')], today)
    expect(p.map((x) => x.label)).toEqual(['Today'])
  })

  it('labels the scope', () => {
    const p = mealPresets(meals, today)
    expect(scopeLabel([], meals, p)).toBe('Everything')
    expect(scopeLabel(['c', 'd'], meals, p)).toBe('This Shabbat')
    expect(scopeLabel(['b'], meals, p)).toBe('Thu · Dinner')
    expect(scopeLabel(['a', 'e'], meals, p)).toBe('2 meals')
  })

  it('remembers a pick for a while, then lets it go', () => {
    const raw = packPicks(['a'], 1000)
    expect(readPicks(raw, 1000 + 60_000)).toEqual(['a'])
    expect(readPicks(raw, 1000 + PICKS_TTL_MS + 1)).toEqual([])
    expect(readPicks('["a"]', 1000)).toEqual([])
    expect(packPicks([], 1000)).toBeNull()
  })
})
