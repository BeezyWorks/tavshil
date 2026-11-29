import { describe, expect, it } from 'vitest'

import type { ShoppingLine, Store } from '@/lib/api/types'

import { linesForStore, moveStore, storeCounts, storeName, validStore } from './model'

const line = (id: string, over: Partial<ShoppingLine> = {}): ShoppingLine => ({
  id,
  name: id,
  need: '',
  checked: false,
  meals: [],
  staple: false,
  ...over,
})
const stores: Store[] = [
  { id: 's1', name: 'Schnucks', isDefault: true },
  { id: 's2', name: 'Costco', isDefault: false },
]
const lines = [
  line('carrots', { storeId: 's2', storeAssigned: true }),
  line('onions', { storeId: 's1' }),
  line('milk', { storeId: 's2', checked: true }),
  line('foil', { storeId: 's1' }),
]

describe('store model', () => {
  it('counts only what is left to buy at each store', () => {
    expect(Object.fromEntries(storeCounts(lines))).toEqual({ s1: 2, s2: 1 })
  })

  it('filters to one store, or keeps all', () => {
    expect(linesForStore(lines, 's2').map((l) => l.id)).toEqual(['carrots', 'milk'])
    expect(linesForStore(lines, null)).toHaveLength(4)
  })

  it('forgets a pick whose store is gone', () => {
    expect(validStore('s2', stores)).toBe('s2')
    expect(validStore('gone', stores)).toBeNull()
    expect(validStore(null, stores)).toBeNull()
  })

  it('moves a store one step and stops at the ends', () => {
    expect(moveStore(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c'])
    expect(moveStore(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b'])
    expect(moveStore(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c'])
    expect(moveStore(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c'])
  })

  it('names a line’s store', () => {
    expect(storeName(lines[0], stores)).toBe('Costco')
    expect(storeName(line('x'), stores)).toBeUndefined()
  })
})
