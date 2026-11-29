import { describe, expect, it } from 'vitest'

import { pickUpNext, upNextLabel, type UpNextCandidate } from './upNext'

const meal = (id: string, date: string, time: number | null, over = {}): UpNextCandidate => ({
  id,
  virtual: false,
  date,
  time,
  guestOf: null,
  dishCount: 1,
  ...over,
})

describe('pickUpNext', () => {
  it('skips guest, empty and virtual meals and meals already past', () => {
    const meals = [
      meal('past', '2027-03-05', 8 * 60),
      meal('guest', '2027-03-05', 19 * 60, { guestOf: 'the Blochs' }),
      meal('empty', '2027-03-05', 19 * 60, { dishCount: 0 }),
      meal('virtual', '2027-03-05', 19 * 60, { virtual: true, id: null }),
      meal('ours', '2027-03-06', 12 * 60),
    ]
    expect(pickUpNext(meals, '2027-03-05', 12 * 60)?.id).toBe('ours')
  })
  it('keeps a meal today with no time or at exactly now, and orders by time', () => {
    const meals = [meal('late', '2027-03-05', 20 * 60), meal('none', '2027-03-05', null)]
    expect(pickUpNext(meals, '2027-03-05', 18 * 60)?.id).toBe('late')
    expect(pickUpNext([meal('now', '2027-03-05', 18 * 60)], '2027-03-05', 18 * 60)?.id).toBe('now')
    expect(pickUpNext([meals[1]], '2027-03-05', 23 * 60)?.id).toBe('none')
  })
  it('returns null when nothing is left', () => {
    expect(pickUpNext([meal('old', '2027-03-04', null)], '2027-03-05', 0)).toBeNull()
  })
})

describe('upNextLabel', () => {
  it('joins weekday and slot', () => {
    expect(upNextLabel('2027-03-05', 'Dinner')).toBe('Friday dinner')
  })
})
