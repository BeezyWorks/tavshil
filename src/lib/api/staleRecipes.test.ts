import { expect, it } from 'vitest'

import { staleRecipes } from './staleRecipes'

it('refetches only recipes that are new here or have changed', () => {
  const list = [
    { id: 'same', changedAt: 5 },
    { id: 'edited', changedAt: 9 },
    { id: 'new', changedAt: 3 },
    { id: 'undated' },
  ]
  const stamps = { same: 5, edited: 5, undated: 1 }
  const saved = (id: string) => id !== 'new'
  expect(staleRecipes(list, stamps, saved).map((r) => r.id)).toEqual(['edited', 'new', 'undated'])
})
