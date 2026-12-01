import { describe, expect, it } from 'vitest'

import type { ShoppingLine, Section } from '@/lib/api/types'

import {
  asksAlways,
  buildSectionView,
  dueText,
  followList,
  gapIndex,
  linesForSections,
  moveBefore,
  sectionCounts,
  sectionName,
  validSections,
} from './model'

const line = (id: string, over: Partial<ShoppingLine> = {}): ShoppingLine => ({
  id,
  name: id,
  need: '',
  checked: false,
  meals: [],
  staple: false,
  ...over,
})
const sections: Section[] = [
  { id: 's1', name: 'Schnucks', isDefault: true, items: [] },
  { id: 's2', name: 'Costco', isDefault: false, items: ['carrots'] },
]
const lines = [
  line('carrots', { sectionId: 's2', sectionAssigned: true }),
  line('onions', { sectionId: 's1' }),
  line('milk', { sectionId: 's2', checked: true }),
  line('foil', { sectionId: 's1' }),
]

describe('gapIndex', () => {
  const h = [40, 80, 40, 60]
  it('moves past a row once its middle is crossed, whatever its height', () => {
    expect(gapIndex(h, 0, 0)).toBe(0)
    expect(gapIndex(h, 0, 39)).toBe(0)
    expect(gapIndex(h, 0, 41)).toBe(1)
    expect(gapIndex(h, 0, 101)).toBe(2)
    expect(gapIndex(h, 3, -19)).toBe(3)
    expect(gapIndex(h, 3, -21)).toBe(2)
    expect(gapIndex(h, 3, -81)).toBe(1)
  })
  it('stops at the ends', () => {
    expect(gapIndex(h, 1, 999)).toBe(3)
    expect(gapIndex(h, 1, -999)).toBe(0)
    expect(gapIndex([40], 0, 500)).toBe(0)
  })
})

describe('reordering with meals picked', () => {
  const ids = (ls: ShoppingLine[]) => ls.map((l) => l.id)

  it('a drop in the picked list lands there, whatever lines are hidden between', () => {
    const picked = [lines[0], lines[3]]
    const order = moveBefore(ids(lines), 'foil', 'carrots')
    const all = order.map((id) => lines.find((l) => l.id === id)!)
    expect(ids(followList(picked, all))).toEqual(['foil', 'carrots'])
    const back = moveBefore(order, 'foil', 'carrots').map((id) => lines.find((l) => l.id === id)!)
    expect(ids(followList(picked, back))).toEqual(['carrots', 'foil'])
  })

  it('takes the section from the whole list and keeps the picked amount', () => {
    const all = [line('carrots', { need: '3 kg', sectionId: 's1', sectionOnce: true })]
    const picked = [line('new'), line('carrots', { need: '1 kg', sectionId: 's2' })]
    const out = followList(picked, all)
    expect(ids(out)).toEqual(['carrots', 'new'])
    expect(out[0]).toMatchObject({ need: '1 kg', sectionId: 's1', sectionOnce: true })
  })
})

describe('section model', () => {
  it('counts only what is left to buy at each section', () => {
    expect(Object.fromEntries(sectionCounts(lines))).toEqual({ s1: 2, s2: 1 })
  })

  it('filters to the picked sections, or keeps all', () => {
    expect(linesForSections(lines, ['s2']).map((l) => l.id)).toEqual(['carrots', 'milk'])
    expect(linesForSections(lines, ['s1', 's2'])).toHaveLength(4)
    expect(linesForSections(lines, [])).toHaveLength(4)
  })

  it('forgets a pick whose section is gone', () => {
    expect(validSections(['s2', 'gone'], sections)).toEqual(['s2'])
  })

  it('names a line’s section', () => {
    expect(sectionName(lines[0], sections)).toBe('Costco')
    expect(sectionName(line('x'), sections)).toBeUndefined()
  })

  it('groups by section, with lines in no section loose above, and folds the rest', () => {
    const today = '2026-11-29'
    const v = buildSectionView(
      [
        line('carrots', { sectionId: 's2', buyBy: today }),
        line('foil'),
        line('onions', { sectionId: 's1', buyBy: '2026-11-30' }),
        line('salt', { sectionId: 's1', staple: true }),
        line('turkey', { sectionId: 's2', buyBy: '2026-12-20' }),
        line('milk', { sectionId: 's2', checked: true }),
      ],
      sections,
      [],
      today,
    )
    expect(v.loose.map((l) => l.id)).toEqual(['foil'])
    expect(v.groups.map((g) => [g.section.name, g.lines.map((l) => l.id)])).toEqual([
      ['Schnucks', ['onions']],
      ['Costco', ['carrots']],
    ])
    expect(v.pantry.map((l) => l.id)).toEqual(['salt'])
    expect(v.later.map((l) => l.id)).toEqual(['turkey'])
    expect(v.cart.map((l) => l.id)).toEqual(['milk'])

    // Picking Costco: only Costco, and nothing loose.
    const c = buildSectionView(
      [line('foil'), line('carrots', { sectionId: 's2' })],
      sections,
      ['s2'],
      today,
    )
    expect(c.loose).toEqual([])
    expect(c.groups.map((g) => g.section.name)).toEqual(['Costco'])
  })

  it('says when a line is due', () => {
    expect(dueText(line('a', { buyBy: '2026-11-28' }), '2026-11-29')).toBe('Today')
    expect(dueText(line('a'), '2026-11-29')).toBeUndefined()
  })

  it('asks "always?" only for a line with no section of its own', () => {
    expect(asksAlways(line('onions', { sectionId: 's1' }), 's2')).toBe(true)
    expect(asksAlways(line('foil'), 's2')).toBe(true)
    expect(asksAlways(line('carrots', { sectionId: 's2', sectionAssigned: true }), 's1')).toBe(
      false,
    )
    expect(asksAlways(line('foil'), null)).toBe(false)
  })
})
