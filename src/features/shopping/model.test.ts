import { describe, expect, it } from 'vitest'

import type { ShoppingLine, Section } from '@/lib/api/types'

import {
  asksAlways,
  buildSectionView,
  dueText,
  linesForSections,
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
