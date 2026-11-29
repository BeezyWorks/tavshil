import { describe, expect, it } from 'vitest'

import { api, testEnv } from './helpers'

const item = (text: string, at: string, completed = false) => ({
  fingerprint: `${text.toLowerCase()}|${at}`,
  text,
  createdAt: at,
  completed,
})
const T1 = '2026-11-01T10:00:00Z'
const T2 = '2026-11-08T10:00:00Z'

/** Carrots are a catalog ingredient once a recipe uses them, so lines for them attach to it. */
async function withCarrots(who: string) {
  await api(
    who,
    'POST',
    '/recipes/import',
    {
      title: 'Carrot soup',
      course: 'soup',
      category: 'parve',
      servings: 6,
      ingredients: ['500 g carrots', '2 onions'],
      steps: ['Simmer.'],
    },
    201,
  )
}

const send = (who: string, items: ReturnType<typeof item>[]) =>
  api(who, 'POST', '/shopping/reminders', { items })
const find = (list: any, re: RegExp) => list.lines.find((l: any) => re.test(l.name))
const statusOf = (r: any, fp: string) => r.results.find((x: any) => x.fingerprint === fp).status

describe('reminders import (Siri bridge)', () => {
  it('adds lines, matches catalog ingredients and picks up remembered sections', async () => {
    const who = 'rem-add'
    await withCarrots(who)
    await api(who, 'POST', '/sections', { name: 'Costco' }, 201)
    await api(who, 'POST', '/sections', { name: 'Schnucks' }, 201)
    await api(who, 'PATCH', '/shopping', { addManual: [{ text: 'carrots', section: 'Costco' }] })
    await api(who, 'PATCH', '/shopping', {
      check: [{ key: find(await api(who, 'GET', '/shopping'), /carrot/i).key, checked: true }],
    })

    const a = item('Carrots', T1)
    const b = item('birthday candles', T1)
    const r = await send(who, [a, b])
    expect(r.importedCount).toBe(2)
    expect(statusOf(r, a.fingerprint)).toBe('imported')
    const carrots = find(r, /carrot/i)
    expect(carrots.key).toMatch(/^ing:/)
    expect(carrots.checked).toBe(false) // wanted again
    expect(carrots.sectionId).toBeTruthy()
    const sections = (await api(who, 'GET', '/sections')).sections
    expect(carrots.sectionId).toBe(sections.find((s: any) => s.name === 'Costco').id)
    expect(find(r, /candles/i).key).toMatch(/^manual:/)
  })

  it('a repeat import, and a second device with the same fingerprints, change nothing', async () => {
    const who = 'rem-repeat'
    const items = [item('oat milk', T1), item('apples', T1)]
    const first = await send(who, items)
    expect(first.importedCount).toBe(2)
    const before = first.lines.length

    const again = await send(who, items)
    expect(again.importedCount).toBe(0)
    expect(again.results.map((x: any) => x.status)).toEqual(['known', 'known'])
    expect(again.lines.length).toBe(before)

    // "Device B" sends the same fingerprints (its own local ids never reach the server).
    const second = await send(who, items.slice().reverse())
    expect(second.importedCount).toBe(0)
    expect(second.lines.length).toBe(before)
  })

  it('two devices at once import it once', async () => {
    const who = 'rem-race'
    await api(who, 'GET', '/shopping') // the household exists before two requests race
    const items = [item('tahini', T1), item('paper towels', T1)]
    const [x, y] = await Promise.all([send(who, items), send(who, items)])
    expect(x.importedCount + y.importedCount).toBe(2)
    const list = await api(who, 'GET', '/shopping')
    expect(list.lines.filter((l: any) => /paper towels/i.test(l.name))).toHaveLength(1)
    expect(list.lines.filter((l: any) => /tahini/i.test(l.name))).toHaveLength(1)
  })

  it('a claim another device has not finished is pending; a stale one is taken over', async () => {
    const who = 'rem-claim'
    const h = await api(who, 'GET', '/household')
    const claim = (fp: string, at: number) =>
      testEnv.DB.prepare(
        'INSERT INTO reminder_imports (id, created_at, updated_at, household_id, fingerprint, imported_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
        .bind(crypto.randomUUID(), at, at, h.id, fp, at)
        .run()
    const fresh = item('tahini', T1)
    const stale = item('paper towels', T1)
    await claim(fresh.fingerprint, Date.now())
    await claim(stale.fingerprint, Date.now() - 10 * 60_000)
    const r = await send(who, [fresh, stale])
    // Pending is never deleted from Reminders by the phone, so nothing is lost if the other device failed.
    expect(r.results.map((x: any) => x.status)).toEqual(['pending', 'imported'])
    expect(r.lines.filter((l: any) => /paper towels/i.test(l.name))).toHaveLength(1)
    expect(r.lines.filter((l: any) => /tahini/i.test(l.name))).toHaveLength(0)
    const again = await send(who, [stale])
    expect(again.results[0].status).toBe('known')
  })

  it('the same text with a new creation time imports again, even after the old line was checked', async () => {
    const who = 'rem-readd'
    await withCarrots(who)
    const old = item('carrots', T1)
    let r = await send(who, [old])
    const key = find(r, /carrot/i).key
    await api(who, 'PATCH', '/shopping', { check: [{ key, checked: true }] })

    // Same fingerprint: still known, line stays checked.
    r = await send(who, [old])
    expect(r.importedCount).toBe(0)
    expect(find(r, /carrot/i).checked).toBe(true)

    // Siri adds it again next week.
    const fresh = item('carrots', T2)
    r = await send(who, [fresh])
    expect(statusOf(r, fresh.fingerprint)).toBe('imported')
    expect(find(r, /carrot/i).checked).toBe(false)
  })

  it('a completed reminder ticks its line once; an old completion never undoes a re-add', async () => {
    const who = 'rem-done'
    await withCarrots(who)
    const old = item('carrots', T1)
    await send(who, [old])
    let r = await send(who, [{ ...old, completed: true }])
    expect(find(r, /carrot/i).checked).toBe(true)

    const fresh = item('carrots', T2)
    r = await send(who, [fresh, { ...old, completed: true }])
    expect(find(r, /carrot/i).checked).toBe(false)
  })

  it('reports open reminders whose line is ticked in Tavshil', async () => {
    const who = 'rem-keep'
    const a = item('lemons', T1)
    const b = item('limes', T1)
    let r = await send(who, [a, b])
    expect(r.checked).toEqual([])
    await api(who, 'PATCH', '/shopping', { check: [{ key: find(r, /lemon/i).key, checked: true }] })
    r = await send(who, [a, b])
    expect(r.checked).toEqual([a.fingerprint])
    r = await send(who, [{ ...a, completed: true }, b])
    expect(r.checked).toEqual([])
  })

  it('ignores an unknown reminder that is already completed', async () => {
    const who = 'rem-ignore'
    const x = item('bananas', T1, true)
    const r = await send(who, [x])
    expect(statusOf(r, x.fingerprint)).toBe('ignored')
    expect(r.importedCount).toBe(0)
    expect(find(r, /banana/i)).toBeUndefined()
    // It was not recorded, so if it is later seen open it still imports.
    const open = await send(who, [{ ...x, completed: false }])
    expect(open.importedCount).toBe(1)
  })

  it('keeps households apart', async () => {
    const a = 'rem-iso-a'
    const b = 'rem-iso-b'
    const x = item('challah flour', T1)
    await send(a, [x])
    const r = await send(b, [x])
    expect(r.importedCount).toBe(1)
    expect(find(await api(a, 'GET', '/shopping'), /challah flour/i)).toBeTruthy()
    expect(await api(b, 'GET', '/shopping')).toMatchObject({ lines: expect.any(Array) })
  })
})
