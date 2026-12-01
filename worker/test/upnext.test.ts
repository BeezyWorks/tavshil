import { afterEach, describe, expect, it, vi } from 'vitest'

import { api, call, ORIGIN, testEnv } from './helpers'
import worker from '../index'

const NY = { lat: 40.7128, lng: -74.006, timeZone: 'America/New_York', israel: false }

/** A moment in New York (EST, before the March DST change): `2027-03-03` at `15:00`. */
const at = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00-05:00`)

afterEach(() => vi.useRealTimers())

async function dish(who: string, title: string) {
  const r = await api(
    who,
    'POST',
    '/recipes/import',
    {
      title,
      course: 'main',
      category: 'parve',
      servings: 4,
      ingredients: ['1 onion'],
      steps: ['Cook.'],
    },
    201,
  )
  return r.version.id as string
}

describe('API key names', () => {
  it('stores an optional name, returns it on create and list, and caps it at 60 characters', async () => {
    const who = 'key-name'
    const named = await api(who, 'POST', '/keys', { scope: 'read', name: '  Siri shortcut ' }, 201)
    expect(named.name).toBe('Siri shortcut')
    const plain = await api(who, 'POST', '/keys', { scope: 'write' }, 201)
    expect(plain.name).toBeNull()
    const listed = await api(who, 'GET', '/keys')
    expect(listed.find((k: any) => k.id === named.id).name).toBe('Siri shortcut')
    expect(listed.find((k: any) => k.id === plain.id).name).toBeNull()
    await api(who, 'POST', '/keys', { scope: 'read', name: 'x'.repeat(61) }, 400)
  })
})

describe('GET /up-next', () => {
  it('skips guest meals, empty meals and meals earlier today', async () => {
    const who = 'next-1'
    await api(who, 'PATCH', '/household', { location: NY })
    const soup = await dish(who, 'Lentil soup')
    const stew = await dish(who, 'Bean stew')
    const meal = (body: object) => api(who, 'POST', '/meals', body, 201)
    await meal({ date: '2027-03-03', slot: 'lunch', time: '11:00', items: [{ versionId: soup }] })
    await meal({
      date: '2027-03-03',
      slot: 'dinner',
      time: '18:00',
      guestOf: 'the Blochs',
      items: [{ versionId: soup }],
    })
    await meal({ date: '2027-03-04', slot: 'lunch', time: '12:00', items: [] })
    await meal({
      date: '2027-03-04',
      slot: 'dinner',
      name: 'Thursday supper',
      time: '19:00',
      items: [{ versionId: stew }, { versionId: soup }],
    })

    vi.useFakeTimers({ toFake: ['Date'] })

    // 10:00 on Wednesday: the 11:00 lunch is still ahead.
    vi.setSystemTime(at('2027-03-03', '10:00'))
    const early = await api(who, 'GET', '/up-next')
    expect(early.today).toBe('2027-03-03')
    expect(early.meal).toMatchObject({
      date: '2027-03-03',
      time: 660,
      timeText: '11:00',
      label: 'Wednesday lunch',
      title: 'Lentil soup',
      mainDish: { title: 'Lentil soup', versionId: soup },
    })

    // 12:00: lunch is over, dinner is ours as guests, Thursday's lunch is empty: Thursday dinner.
    vi.setSystemTime(at('2027-03-03', '12:00'))
    const later = await api(who, 'GET', '/up-next')
    expect(later.meal).toMatchObject({
      date: '2027-03-04',
      time: 1140,
      label: 'Thursday dinner',
      title: 'Bean stew',
      mainDish: { title: 'Bean stew' },
    })
    expect(later.meal.people).toBeGreaterThanOrEqual(0)

    // Today's prep rides along for the home-screen widget, and is there even with no meal ahead.
    expect(early.prep).toMatchObject({ left: expect.any(Number), tasks: expect.any(Array) })
    for (const t of early.prep.tasks)
      expect(t).toMatchObject({ key: expect.any(String), start: expect.any(Number), done: false })

    // The same through /v1 with a read key.
    const key = await api(who, 'POST', '/keys', { scope: 'read' }, 201)
    const res = await worker.fetch(
      new Request(`${ORIGIN}/v1/up-next`, { headers: { authorization: `Bearer ${key.key}` } }),
      testEnv,
    )
    expect(res.status).toBe(200)
    expect(((await res.json()) as any).meal.date).toBe('2027-03-04')
  })

  it('uses the household’s time zone, not UTC', async () => {
    const who = 'next-tz'
    await api(who, 'PATCH', '/household', { location: NY })
    const soup = await dish(who, 'Tz soup')
    await api(
      who,
      'POST',
      '/meals',
      { date: '2027-03-03', slot: 'dinner', time: '19:00', items: [{ versionId: soup }] },
      201,
    )
    vi.useFakeTimers({ toFake: ['Date'] })
    // 02:00 UTC on the 4th is 21:00 on the 3rd in New York: 19:00 is over there, though not in UTC.
    vi.setSystemTime(new Date('2027-03-04T02:00:00Z'))
    const res = await api(who, 'GET', '/up-next')
    expect(res.today).toBe('2027-03-03')
    expect(res.meal).toBeNull()
    // 22:00 UTC on the 3rd is 17:00 in New York: still ahead.
    vi.setSystemTime(new Date('2027-03-03T22:00:00Z'))
    expect((await api(who, 'GET', '/up-next')).meal.date).toBe('2027-03-03')
  })

  it('rolls over to next week, and is null with nothing planned', async () => {
    const who = 'next-3'
    await api(who, 'PATCH', '/household', { location: NY })
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(at('2027-03-06', '23:00'))
    expect((await api(who, 'GET', '/up-next')).meal).toBeNull()

    const soup = await dish(who, 'Sunday soup')
    await api(
      who,
      'POST',
      '/meals',
      { date: '2027-03-07', slot: 'dinner', time: '18:00', items: [{ versionId: soup }] },
      201,
    )
    const res = await api(who, 'GET', '/up-next')
    expect(res.today).toBe('2027-03-06')
    expect(res.meal).toMatchObject({ date: '2027-03-07', title: 'Sunday soup' })
  })

  it('requires sign-in', async () => {
    expect((await call('GET', '/api/up-next')).status).toBe(401)
  })
})
