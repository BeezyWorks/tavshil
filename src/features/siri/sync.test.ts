import { describe, expect, it } from 'vitest'

import {
  defaultList,
  describeSyncStatus,
  errorText,
  fingerprint,
  parseSettings,
  parseSyncStatus,
  planActions,
  planSend,
  resolveList,
  type DeviceReminder,
} from './sync'

const rem = (id: string, title: string, at: string | null, completed = false): DeviceReminder => ({
  id,
  title,
  creationDate: at,
  completed,
})

describe('fingerprint', () => {
  it('ignores case, spacing and sub-second differences', () => {
    const a = fingerprint('Carrots', '2026-11-01T10:00:00.120Z')
    expect(a).toBe('carrots|2026-11-01T10:00:00Z')
    expect(fingerprint('  carrots ', new Date('2026-11-01T10:00:00.900Z'))).toBe(a)
    expect(fingerprint('Olive   oil', 1793527200000)).toBe(fingerprint('olive oil', 1793527200000))
  })
  it('differs when the creation time differs (a re-add next week)', () => {
    expect(fingerprint('carrots', '2026-11-01T10:00:00Z')).not.toBe(
      fingerprint('carrots', '2026-11-08T10:00:00Z'),
    )
  })
  it('is null without a usable date or title', () => {
    expect(fingerprint('carrots', null)).toBeNull()
    expect(fingerprint('carrots', 'not a date')).toBeNull()
    expect(fingerprint('   ', '2026-11-01T10:00:00Z')).toBeNull()
  })
})

const T = '2026-11-01T10:00:00Z'
const fp = (title: string, at = T) => fingerprint(title, at)!

describe('planSend', () => {
  const list = [
    rem('1', 'Carrots', T),
    rem('2', 'Milk', T, true),
    rem('3', 'carrots', '2026-11-01T10:00:00.4Z'), // same fingerprint as 1
    rem('4', 'No date', null),
  ]
  it('sends open reminders only in delete mode, once each, skipping undated ones', () => {
    expect(planSend(list, 'delete').map((i) => i.text)).toEqual(['Carrots'])
  })
  it('adds completed ones in keep mode, open first', () => {
    const items = planSend(list, 'keep')
    expect(items.map((i) => [i.text, i.completed])).toEqual([
      ['Carrots', false],
      ['Milk', true],
    ])
    expect(items[0].fingerprint).toBe(fp('carrots'))
  })
  it('caps the batch, keeping open ones', () => {
    const many = [rem('d', 'done', T, true), rem('a', 'a', T), rem('b', 'b', T)]
    expect(planSend(many, 'keep', 2).map((i) => i.text)).toEqual(['a', 'b'])
  })
})

describe('planActions', () => {
  const reminders = [
    rem('1', 'Carrots', T),
    rem('2', 'Milk', T),
    rem('3', 'Eggs', T),
    rem('4', 'Done already', T, true),
  ]
  const answer = {
    results: [
      { fingerprint: fp('Carrots'), status: 'imported' as const },
      { fingerprint: fp('Milk'), status: 'known' as const },
      { fingerprint: fp('Eggs'), status: 'ignored' as const },
    ],
    checked: [fp('Milk')],
  }
  it('delete mode removes open reminders that are imported or known', () => {
    expect(planActions(reminders, answer, 'delete')).toEqual({ remove: ['1', '2'], complete: [] })
  })
  it('delete mode keeps a reminder another phone is still importing', () => {
    const pending = {
      results: [{ fingerprint: fp('Carrots'), status: 'pending' as const }],
      checked: [],
    }
    expect(planActions(reminders, pending, 'delete')).toEqual({ remove: [], complete: [] })
  })
  it('keep mode marks done only where the line is ticked in Tavshil', () => {
    expect(planActions(reminders, answer, 'keep')).toEqual({ remove: [], complete: ['2'] })
  })
  it('leaves what the server did not mention alone', () => {
    expect(planActions(reminders, { results: [], checked: [] }, 'delete').remove).toEqual([])
  })
  it('removes every local copy of one fingerprint', () => {
    const twins = [rem('a', 'Milk', T), rem('b', 'milk', T)]
    expect(planActions(twins, answer, 'delete').remove).toEqual(['a', 'b'])
  })
})

describe('lists and settings', () => {
  const lists = [
    { id: 'a', title: 'Home' },
    { id: 'b', title: 'Shopping' },
    { id: 'c', title: 'Groceries' },
  ]
  it('offers a shopping-like list by default', () => {
    expect(defaultList(lists)?.id).toBe('b')
    expect(defaultList([{ title: 'Costco groceries' }])).toBeTruthy()
    expect(defaultList([{ title: 'Home' }])).toBeUndefined()
  })
  it('finds the list by id, else by an unambiguous title', () => {
    expect(resolveList(lists, { listId: 'c', listTitle: 'x' })?.id).toBe('c')
    expect(resolveList(lists, { listId: 'zz', listTitle: 'Shopping' })?.id).toBe('b')
    const twins = [...lists, { id: 'd', title: 'Shopping' }]
    expect(resolveList(twins, { listId: 'zz', listTitle: 'Shopping' })).toBeUndefined()
    expect(resolveList(lists, { listId: null, listTitle: null })).toBeUndefined()
  })
  it('parses saved settings defensively', () => {
    expect(parseSettings(null)).toMatchObject({ enabled: false, mode: 'delete' })
    expect(parseSettings('{oops')).toMatchObject({ enabled: false })
    expect(
      parseSettings(JSON.stringify({ enabled: true, listId: 'b', listTitle: 'S', mode: 'keep' })),
    ).toEqual({ enabled: true, listId: 'b', listTitle: 'S', mode: 'keep' })
    expect(parseSettings(JSON.stringify({ enabled: 'yes', mode: 'weird' }))).toMatchObject({
      enabled: false,
      mode: 'delete',
    })
  })
})

describe('sync status', () => {
  const now = Date.parse('2026-11-29T12:00:00Z')

  it('says why nothing was sent, counting reminders with no creation date', () => {
    const text = describeSyncStatus(
      { at: now - 3 * 60_000, kind: 'nothing', list: 'Shopping', open: 2, usable: 0 },
      now,
    )
    expect(text).toBe(
      'Last sync 3 min ago: 2 open reminders in “Shopping”, 2 without a creation date (skipped), nothing to add.',
    )
  })

  it('reports what was added', () => {
    const text = describeSyncStatus(
      { at: now, kind: 'sent', list: 'Shopping', sent: 1, imported: 1, pending: 0, removed: 1 },
      now,
    )
    expect(text).toBe(
      'Last sync just now: sent 1 from “Shopping”, 1 added, 1 removed from Reminders.',
    )
  })

  it('names the failing step', () => {
    const text = describeSyncStatus(
      { at: now - 2 * 3_600_000, kind: 'error', step: 'send', message: 'HTTP 403' },
      now,
    )
    expect(text).toBe('Last sync 2 h ago failed while sending to Tavshil: HTTP 403')
  })

  it('reads a saved status defensively', () => {
    expect(parseSyncStatus(null)).toBeNull()
    expect(parseSyncStatus('{"kind":"weird","at":1}')).toBeNull()
    expect(parseSyncStatus('not json')).toBeNull()
    expect(parseSyncStatus('{"kind":"noList","at":5}')).toEqual({ kind: 'noList', at: 5 })
  })

  it('turns anything thrown into a line', () => {
    expect(errorText(new Error('boom'))).toBe('boom')
    expect(errorText('plain')).toBe('plain')
    expect(errorText({ code: 1 })).toBe('{"code":1}')
  })
})
