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

describe('stores', () => {
  it('with no stores the list is unchanged and says so', async () => {
    const who = 'stores-none'
    await setup(who)
    const list = await api(who, 'GET', '/shopping')
    expect(list.stores).toEqual([])
    expect(line(list, /carrot/i)).toMatchObject({ storeId: null, storeAssigned: false })
    expect(list.lines.length).toBeGreaterThan(0)
  })

  it('creates, renames, reorders, defaults and deletes stores', async () => {
    const who = 'stores-crud'
    const a = await api(who, 'POST', '/stores', { name: 'Schnucks' }, 201)
    expect(a.isDefault).toBe(true) // the first store is the default
    const b = await api(who, 'POST', '/stores', { name: 'Costco' }, 201)
    expect(b.isDefault).toBe(false)
    await api(who, 'POST', '/stores', { name: 'costco' }, 409)
    const c = await api(who, 'POST', '/stores', { name: 'Trader Joe’s' }, 201)

    let r = await api(who, 'PATCH', `/stores/${b.id}`, { name: 'Costco Wholesale' })
    expect(r.stores.map((s: any) => s.name)).toEqual([
      'Schnucks',
      'Costco Wholesale',
      'Trader Joe’s',
    ])
    r = await api(who, 'POST', '/stores/order', { order: [c.id, 'Schnucks'] })
    expect(r.stores.map((s: any) => s.name)).toEqual([
      'Trader Joe’s',
      'Schnucks',
      'Costco Wholesale',
    ])
    expect(r.stores.map((s: any) => s.position)).toEqual([0, 1, 2])

    r = await api(who, 'PATCH', `/stores/${c.id}`, { default: true })
    expect(r.stores.filter((s: any) => s.isDefault).map((s: any) => s.name)).toEqual([
      'Trader Joe’s',
    ])

    // Deleting the default moves the default to the first store left.
    const del = await api(who, 'DELETE', `/stores/${c.id}`)
    expect(del.stores.map((s: any) => [s.name, s.isDefault])).toEqual([
      ['Schnucks', true],
      ['Costco Wholesale', false],
    ])
    await api(who, 'DELETE', `/stores/${c.id}`, undefined, 404)
    // Another household sees none of it.
    expect((await api('stores-crud-other', 'GET', '/stores')).stores).toEqual([])
  })

  it('sets stores up in one go, keeping existing ones', async () => {
    const who = 'stores-setup'
    await api(who, 'POST', '/stores', { name: 'Costco' }, 201)
    const r = await api(who, 'PUT', '/stores', {
      stores: [{ name: 'Schnucks', default: true }, { name: 'costco' }, { name: 'Trader Joe’s' }],
    })
    expect(r.stores.map((s: any) => [s.name, s.isDefault])).toEqual([
      ['Schnucks', true],
      ['Costco', false],
      ['Trader Joe’s', false],
    ])
  })

  it('remembers a store per item: planned lines and typed lines, with default fallback and filtering', async () => {
    const who = 'stores-assign'
    await setup(who)
    await api(who, 'PUT', '/stores', {
      stores: [{ name: 'Schnucks', default: true }, { name: 'Costco' }, { name: 'Trader Joe’s' }],
    })
    let list = await api(who, 'GET', '/shopping')
    const [schnucks, costco, tj] = list.stores
    expect(list.stores.map((s: any) => s.name)).toEqual(['Schnucks', 'Costco', 'Trader Joe’s'])
    // Everything starts at the default store.
    expect(list.lines.every((l: any) => l.storeId === schnucks.id && !l.storeAssigned)).toBe(true)
    expect(schnucks.count).toBe(list.buyCount)

    // Carrots -> Costco, by the planned line's key.
    const carrots = line(list, /carrot/i)
    expect(carrots.key).toMatch(/^ing:/)
    list = await api(who, 'PATCH', '/shopping', { assign: [{ key: carrots.key, store: 'Costco' }] })
    expect(line(list, /carrot/i)).toMatchObject({ storeId: costco.id, storeAssigned: true })
    expect(line(list, /onion/i)).toMatchObject({ storeId: schnucks.id, storeAssigned: false })

    // Typing "carrots" attaches to the same ingredient: one line, still at Costco.
    list = await api(who, 'PATCH', '/shopping', { addManual: ['carrots'] })
    expect(list.lines.filter((l: any) => /carrot/i.test(l.name))).toHaveLength(1)
    expect(line(list, /carrot/i)).toMatchObject({ storeId: costco.id, storeAssigned: true })

    // A typed item with no ingredient: assigned by name, found again by a differently spelled name.
    list = await api(who, 'PATCH', '/shopping', {
      addManual: [{ text: 'Whole Milk', store: 'Trader Joe’s' }],
    })
    const milk = line(list, /milk/i)
    expect(milk).toMatchObject({ manual: true, storeId: tj.id, storeAssigned: true })
    // Remove it and type it again with no store: the assignment is remembered per item.
    list = await api(who, 'PATCH', '/shopping', { removeKeys: [milk.key] })
    expect(line(list, /milk/i)).toBeUndefined()
    list = await api(who, 'PATCH', '/shopping', { addManual: ['whole milks'] })
    expect(line(list, /milk/i)).toMatchObject({ storeId: tj.id, storeAssigned: true })

    // Per-store counts and the store filter.
    expect(Object.fromEntries(list.stores.map((s: any) => [s.name, s.count]))).toMatchObject({
      Costco: 1,
      'Trader Joe’s': 1,
    })
    const atCostco = await api(who, 'GET', `/shopping?storeId=${costco.id}`)
    expect(names(atCostco)).toEqual([carrots.name.toLowerCase()])
    expect(atCostco.storeId).toBe(costco.id)
    const byName = await api(who, 'GET', `/shopping?storeId=trader joe's`)
    expect(names(byName)).toEqual(['whole milks'])
    // The default store's view includes items with no store of their own.
    const atSchnucks = await api(who, 'GET', `/shopping?storeId=${schnucks.id}`)
    expect(line(atSchnucks, /onion/i)).toBeTruthy()
    expect(line(atSchnucks, /carrot/i)).toBeUndefined()
    await api(who, 'GET', '/shopping?storeId=nowhere', undefined, 404)

    // Unassigning sends it back to the default.
    list = await api(who, 'PATCH', '/shopping', { assign: [{ name: 'carrots', store: null }] })
    expect(line(list, /carrot/i)).toMatchObject({ storeId: schnucks.id, storeAssigned: false })

    // Deleting a store clears its assignments: Trader Joe's milk goes to the default.
    await api(who, 'DELETE', `/stores/${tj.id}`)
    list = await api(who, 'GET', '/shopping')
    expect(line(list, /milk/i)).toMatchObject({ storeId: schnucks.id, storeAssigned: false })
    expect(list.stores.map((s: any) => s.name)).toEqual(['Schnucks', 'Costco'])
  })

  it('works over MCP: stores, then "add milk, I get it at Trader Joe’s"', async () => {
    const who = 'stores-mcp'
    const token = await sign(who)
    const set = await tool(token, 'manage_stores', {
      action: 'set_up',
      stores: [{ name: 'Schnucks', default: true }, { name: 'Costco' }, { name: 'Trader Joe’s' }],
    })
    expect(set.isError).toBe(false)
    expect(set.data.stores.map((s: any) => s.name)).toEqual(['Schnucks', 'Costco', 'Trader Joe’s'])
    const bad = await tool(token, 'manage_stores', { action: 'rename', ref: 'Costco' })
    expect(bad.isError).toBe(true)

    const up = await tool(token, 'update_shopping_list', {
      addManual: [{ text: 'milk', store: 'Trader Joe’s' }],
    })
    expect(up.isError).toBe(false)
    const got = await tool(token, 'get_shopping_list', { storeId: 'Trader Joe’s' })
    expect(got.data.lines.map((l: any) => l.name.toLowerCase())).toEqual(['milk'])
    expect(got.data.stores.map((s: any) => s.count)).toEqual([0, 0, 1])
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
