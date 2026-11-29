import { describe, expect, it } from 'vitest'

import { expiresIn } from './invites'

const DAY = 86_400_000

describe('expiresIn', () => {
  const now = 1_700_000_000_000
  it('counts whole days, rounding up', () => {
    expect(expiresIn(now + 14 * DAY, now)).toBe('in 14 days')
    expect(expiresIn(now + 13.2 * DAY, now)).toBe('in 14 days')
    expect(expiresIn(now + 2 * DAY - 1, now)).toBe('in 2 days')
  })
  it('says tomorrow and today', () => {
    expect(expiresIn(now + DAY, now)).toBe('tomorrow')
    expect(expiresIn(now + 3600_000, now)).toBe('tomorrow')
    expect(expiresIn(now, now)).toBe('today')
    expect(expiresIn(now - DAY, now)).toBe('today')
  })
})
