import { describe, expect, it } from 'vitest'

import { api, nextFriday, sign, tool } from './helpers'

const NY = { lat: 40.7128, lng: -74.006, timeZone: 'America/New_York', israel: false }

/** A Friday night meal with a carrot soup, so `carrots` and `onions` are planned lines. */
async function setup(who: string) {
  await api(who, 'PATCH', '/household', { location: NY })
  const soup = await api(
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
  const friday = await nextFriday(who)
  await api(
    who,
    'POST',
    '/meals',
    { date: friday, name: 'Friday night', time: '19:00', items: [{ versionId: soup.version.id }] },
    201,
  )
}

const line = (list: any, re: RegExp) => list.lines.find((l: any) => re.test(l.name))
const names = (list: any) => list.lines.map((l: any) => l.name.toLowerCase()).sort()

describe('sections', () => {
  it('with no sections the list is unchanged and says so', async () => {
    const who = 'sections-none'
    await setup(who)
    const list = await api(who, 'GET', '/shopping')
    expect(list.sections).toEqual([])
    expect(line(list, /carrot/i)).toMatchObject({ sectionId: null, sectionAssigned: false })
    expect(list.lines.length).toBeGreaterThan(0)
  })

  it('creates, renames, reorders, defaults and deletes sections', async () => {
    const who = 'sections-crud'
    const a = await api(who, 'POST', '/sections', { name: 'Schnucks' }, 201)
    expect(a.isDefault).toBe(false) // a default is optional
    const b = await api(who, 'POST', '/sections', { name: 'Costco' }, 201)
    expect(b.isDefault).toBe(false)
    await api(who, 'POST', '/sections', { name: 'costco' }, 409)
    const c = await api(who, 'POST', '/sections', { name: 'Trader Joe’s' }, 201)

    let r = await api(who, 'PATCH', `/sections/${b.id}`, { name: 'Costco Wholesale' })
    expect(r.sections.map((s: any) => s.name)).toEqual([
      'Schnucks',
      'Costco Wholesale',
      'Trader Joe’s',
    ])
    r = await api(who, 'POST', '/sections/order', { order: [c.id, 'Schnucks'] })
    expect(r.sections.map((s: any) => s.name)).toEqual([
      'Trader Joe’s',
      'Schnucks',
      'Costco Wholesale',
    ])
    expect(r.sections.map((s: any) => s.position)).toEqual([0, 1, 2])

    r = await api(who, 'PATCH', `/sections/${c.id}`, { default: true })
    expect(r.sections.filter((s: any) => s.isDefault).map((s: any) => s.name)).toEqual([
      'Trader Joe’s',
    ])

    // default false clears it; another default moves it.
    r = await api(who, 'PATCH', `/sections/${c.id}`, { default: false })
    expect(r.sections.some((s: any) => s.isDefault)).toBe(false)
    r = await api(who, 'PATCH', `/sections/${c.id}`, { default: true })

    // Deleting the default leaves no default.
    const del = await api(who, 'DELETE', `/sections/${c.id}`)
    expect(del.sections.map((s: any) => [s.name, s.isDefault])).toEqual([
      ['Schnucks', false],
      ['Costco Wholesale', false],
    ])
    await api(who, 'DELETE', `/sections/${c.id}`, undefined, 404)
    // Another household sees none of it.
    expect((await api('sections-crud-other', 'GET', '/sections')).sections).toEqual([])
  })

  it('sets sections up in one go, keeping existing ones', async () => {
    const who = 'sections-setup'
    await api(who, 'POST', '/sections', { name: 'Costco' }, 201)
    const r = await api(who, 'PUT', '/sections', {
      sections: [{ name: 'Schnucks', default: true }, { name: 'costco' }, { name: 'Trader Joe’s' }],
    })
    expect(r.sections.map((s: any) => [s.name, s.isDefault])).toEqual([
      ['Schnucks', true],
      ['Costco', false],
      ['Trader Joe’s', false],
    ])
  })

  it('remembers a section per item: planned lines and typed lines, with default fallback and filtering', async () => {
    const who = 'sections-assign'
    await setup(who)
    await api(who, 'PUT', '/sections', {
      sections: [{ name: 'Schnucks', default: true }, { name: 'Costco' }, { name: 'Trader Joe’s' }],
    })
    let list = await api(who, 'GET', '/shopping')
    const [schnucks, costco, tj] = list.sections
    expect(list.sections.map((s: any) => s.name)).toEqual(['Schnucks', 'Costco', 'Trader Joe’s'])
    // Everything starts at the default section.
    expect(list.lines.every((l: any) => l.sectionId === schnucks.id && !l.sectionAssigned)).toBe(
      true,
    )
    expect(schnucks.count).toBe(list.buyCount)

    // Carrots -> Costco, by the planned line's key.
    const carrots = line(list, /carrot/i)
    expect(carrots.key).toMatch(/^ing:/)
    list = await api(who, 'PATCH', '/shopping', {
      assign: [{ key: carrots.key, section: 'Costco' }],
    })
    expect(line(list, /carrot/i)).toMatchObject({ sectionId: costco.id, sectionAssigned: true })
    expect(line(list, /onion/i)).toMatchObject({ sectionId: schnucks.id, sectionAssigned: false })

    // Typing "carrots" attaches to the same ingredient: one line, still at Costco.
    list = await api(who, 'PATCH', '/shopping', { addManual: ['carrots'] })
    expect(list.lines.filter((l: any) => /carrot/i.test(l.name))).toHaveLength(1)
    expect(line(list, /carrot/i)).toMatchObject({ sectionId: costco.id, sectionAssigned: true })

    // A typed item with no ingredient: assigned by name, found again by a differently spelled name.
    list = await api(who, 'PATCH', '/shopping', {
      addManual: [{ text: 'Whole Milk', section: 'Trader Joe’s' }],
    })
    const milk = line(list, /milk/i)
    expect(milk).toMatchObject({ manual: true, sectionId: tj.id, sectionAssigned: true })
    // Remove it and type it again with no section: the assignment is remembered per item.
    list = await api(who, 'PATCH', '/shopping', { removeKeys: [milk.key] })
    expect(line(list, /milk/i)).toBeUndefined()
    list = await api(who, 'PATCH', '/shopping', { addManual: ['whole milks'] })
    expect(line(list, /milk/i)).toMatchObject({ sectionId: tj.id, sectionAssigned: true })

    // Per-section counts and the section filter.
    expect(Object.fromEntries(list.sections.map((s: any) => [s.name, s.count]))).toMatchObject({
      Costco: 1,
      'Trader Joe’s': 1,
    })
    const atCostco = await api(who, 'GET', `/shopping?sectionId=${costco.id}`)
    expect(names(atCostco)).toEqual([carrots.name.toLowerCase()])
    expect(atCostco.sectionId).toBe(costco.id)
    const byName = await api(who, 'GET', `/shopping?sectionId=trader joe's`)
    expect(names(byName)).toEqual(['whole milks'])
    // The default section's view includes items with no section of their own.
    const atSchnucks = await api(who, 'GET', `/shopping?sectionId=${schnucks.id}`)
    expect(line(atSchnucks, /onion/i)).toBeTruthy()
    expect(line(atSchnucks, /carrot/i)).toBeUndefined()
    await api(who, 'GET', '/shopping?sectionId=nowhere', undefined, 404)

    // Unassigning sends it back to the default.
    list = await api(who, 'PATCH', '/shopping', { assign: [{ name: 'carrots', section: null }] })
    expect(line(list, /carrot/i)).toMatchObject({ sectionId: schnucks.id, sectionAssigned: false })

    // Deleting a section clears its assignments: Trader Joe's milk goes to the default.
    await api(who, 'DELETE', `/sections/${tj.id}`)
    list = await api(who, 'GET', '/shopping')
    expect(line(list, /milk/i)).toMatchObject({ sectionId: schnucks.id, sectionAssigned: false })
    expect(list.sections.map((s: any) => s.name)).toEqual(['Schnucks', 'Costco'])
  })

  it('moves a line for this trip only, and with no default leaves items in no section', async () => {
    const who = 'sections-move'
    await setup(who)
    await api(who, 'PUT', '/sections', {
      sections: [{ name: 'Costco' }, { name: 'Trader Joe’s' }, { name: 'Schnucks' }],
    })
    let list = await api(who, 'GET', '/shopping')
    const [costco, tj, schnucks] = list.sections
    // No default: nothing is in a section until it is put there.
    expect(line(list, /onion/i)).toMatchObject({ sectionId: null, sectionAssigned: false })

    list = await api(who, 'PATCH', '/shopping', {
      assign: [
        { name: 'carrots', section: 'Costco' },
        { name: 'milk', section: 'Trader Joe’s' },
      ],
    })
    expect(line(list, /carrot/i)).toMatchObject({ sectionId: costco.id, sectionOnce: false })
    // The remembered items show on the section, including milk, which is not on the list.
    const secs = (await api(who, 'GET', '/sections')).sections
    expect(secs.find((s: any) => s.name === 'Costco').items).toEqual(['carrots'])
    expect(secs.find((s: any) => s.name === 'Trader Joe’s').items).toEqual(['milk'])

    // Milk at Schnucks this week: the line moves, the rule stays.
    list = await api(who, 'PATCH', '/shopping', { addManual: ['milk'] })
    const milk = line(list, /milk/i)
    expect(milk).toMatchObject({ sectionId: tj.id, sectionAssigned: true })
    list = await api(who, 'PATCH', '/shopping', { move: [{ key: milk.key, section: 'Schnucks' }] })
    expect(line(list, /milk/i)).toMatchObject({
      sectionId: schnucks.id,
      sectionAssigned: true,
      sectionOnce: true,
    })
    expect(
      (await api(who, 'GET', '/sections')).sections.find((s: any) => s.name === 'Trader Joe’s')
        .items,
    ).toEqual(['milk'])

    // A planned line with no section can be moved too, and moving it home clears the move.
    const onions = line(list, /onion/i)
    list = await api(who, 'PATCH', '/shopping', { move: [{ key: onions.key, section: costco.id }] })
    expect(line(list, /onion/i)).toMatchObject({ sectionId: costco.id, sectionOnce: true })
    list = await api(who, 'PATCH', '/shopping', { move: [{ key: onions.key, section: null }] })
    expect(line(list, /onion/i)).toMatchObject({ sectionId: null, sectionOnce: false })

    // Needed again (everything unchecked): the move is over, milk is back at Trader Joe's.
    list = await api(who, 'PATCH', '/shopping', { uncheckAll: true })
    expect(line(list, /milk/i)).toMatchObject({ sectionId: tj.id, sectionOnce: false })

    // "Always" after a move: assigning by key also undoes the move.
    await api(who, 'PATCH', '/shopping', { move: [{ key: milk.key, section: 'Costco' }] })
    list = await api(who, 'PATCH', '/shopping', {
      assign: [{ key: milk.key, section: 'Costco' }],
    })
    expect(line(list, /milk/i)).toMatchObject({ sectionId: costco.id, sectionOnce: false })
  })

  it('works over MCP: sections, then "add milk, I get it at Trader Joe’s"', async () => {
    const who = 'sections-mcp'
    const token = await sign(who)
    const set = await tool(token, 'manage_sections', {
      action: 'set_up',
      sections: [{ name: 'Schnucks', default: true }, { name: 'Costco' }, { name: 'Trader Joe’s' }],
    })
    expect(set.isError).toBe(false)
    expect(set.data.sections.map((s: any) => s.name)).toEqual([
      'Schnucks',
      'Costco',
      'Trader Joe’s',
    ])
    const bad = await tool(token, 'manage_sections', { action: 'rename', ref: 'Costco' })
    expect(bad.isError).toBe(true)

    const up = await tool(token, 'update_shopping_list', {
      addManual: [{ text: 'milk', section: 'Trader Joe’s' }],
    })
    expect(up.isError).toBe(false)
    const got = await tool(token, 'get_shopping_list', { sectionId: 'Trader Joe’s' })
    expect(got.data.lines.map((l: any) => l.name.toLowerCase())).toEqual(['milk'])
    expect(got.data.sections.map((s: any) => s.count)).toEqual([0, 0, 1])
  })

  it('assigns items not on the list, and a wrong section changes nothing and names the near match', async () => {
    const who = 'sections-mcp-assign'
    const token = await sign(who)
    const none = await tool(token, 'update_shopping_list', {
      assign: [{ name: 'butter', section: 'Costco' }],
    })
    expect(none.isError).toBe(true)
    expect(JSON.stringify(none.data ?? none)).toMatch(/no sections yet/i)

    await tool(token, 'manage_sections', {
      action: 'set_up',
      sections: [{ name: 'Schnucks', default: true }, { name: 'Costco' }],
    })
    const typo = await tool(token, 'update_shopping_list', {
      assign: [
        { name: 'eggs', section: 'Costco' },
        { name: 'butter', section: 'Castaco' },
      ],
    })
    expect(typo.isError).toBe(true)
    expect(JSON.stringify(typo.data ?? typo)).toMatch(/Did you mean \\"Costco\\"/)
    // Nothing was applied, not even the valid "eggs".
    const after = await tool(token, 'get_shopping_list', { sectionId: 'Costco' })
    expect(after.data.lines).toEqual([])

    const ok = await tool(token, 'update_shopping_list', {
      assign: [
        { name: 'eggs', section: 'costco' },
        { name: 'butter', section: 'Costco' },
      ],
    })
    expect(ok.isError).toBe(false)
    const add = await tool(token, 'update_shopping_list', { addManual: ['eggs'] })
    expect(add.isError).toBe(false)
    const got = await tool(token, 'get_shopping_list', { sectionId: 'Costco' })
    expect(got.data.lines.map((l: any) => l.name.toLowerCase())).toContain('eggs')
  })
})

describe('manual shopping lines', () => {
  it('attach to a known ingredient and merge with its planned line', async () => {
    const who = 'manual-attach'
    await setup(who)
    let list = await api(who, 'PATCH', '/shopping', { addManual: ['Carrot'] })
    const carrots = list.lines.filter((l: any) => /carrot/i.test(l.name))
    expect(carrots).toHaveLength(1)
    // It is the planned line (with its meals), not a second line.
    expect(carrots[0].meals.length).toBe(1)
    expect(carrots[0].key).toMatch(/^ing:/)
    // Remove the meal's need: the typed line stays on its own, under the same key.
    const keep = carrots[0].key
    list = await api(who, 'GET', '/shopping?from=2000-01-01&to=2000-01-02')
    const alone = list.lines.find((l: any) => l.key === keep)
    expect(alone).toMatchObject({ manual: true, meals: [], name: expect.stringMatching(/carrot/i) })
    // Ticking it works like any line.
    list = await api(who, 'PATCH', '/shopping', { check: [{ key: keep, checked: true }] })
    expect(list.lines.find((l: any) => l.key === keep).checked).toBe(true)
  })

  it('a typed line stays on the list when use-soon covers what the meals need', async () => {
    const who = 'manual-covered'
    await setup(who)
    await api(
      who,
      'POST',
      '/pantry',
      { name: 'carrots', quantity: '2 kg', expiresOn: '2099-01-01' },
      201,
    )
    let list = await api(who, 'GET', '/shopping')
    expect(line(list, /carrot/i)).toMatchObject({ covered: true, asked: false })
    const before = list.buyCount
    list = await api(who, 'PATCH', '/shopping', { addManual: ['carrots'] })
    expect(line(list, /carrot/i)).toMatchObject({ covered: false, asked: true, checked: false })
    expect(list.buyCount).toBe(before + 1)
  })

  it('adding what an unchecked line already says is a no-op, but a bought one comes back', async () => {
    const who = 'manual-dedupe'
    let list = await api(who, 'PATCH', '/shopping', {
      addManual: ['Tin foil', 'tin foil', 'Tin  foils'],
    })
    expect(list.lines.map((l: any) => l.name)).toEqual(['Tin foil'])
    list = await api(who, 'PATCH', '/shopping', { addManual: [{ text: 'TIN FOIL', note: 'x' }] })
    expect(list.lines).toHaveLength(1)

    // Once it is checked off, adding it again is a new line.
    const key = list.lines[0].key
    await api(who, 'PATCH', '/shopping', { check: [{ key, checked: true }] })
    list = await api(who, 'PATCH', '/shopping', { addManual: ['tin foil'] })
    expect(list.lines).toHaveLength(2)

    // Same for a line attached to a catalog ingredient: re-adding a bought one unchecks it, adding twice changes nothing.
    await setup(who)
    list = await api(who, 'PATCH', '/shopping', { addManual: ['onions'] })
    const onions = list.lines.filter((l: any) => /onion/i.test(l.name))
    expect(onions).toHaveLength(1)
    await api(who, 'PATCH', '/shopping', { check: [{ key: onions[0].key, checked: true }] })
    list = await api(who, 'PATCH', '/shopping', { addManual: ['onion', 'onions'] })
    const again = list.lines.filter((l: any) => /onion/i.test(l.name))
    expect(again).toHaveLength(1)
    expect(again[0].checked).toBe(false)
  })
})
