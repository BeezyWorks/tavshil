import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'

import { api, call, nextFriday } from './helpers'

describe('households', () => {
  it('creates a household of one with their own person on first request', async () => {
    const h = await api('hh-a', 'GET', '/household')
    expect(h.members).toHaveLength(1)
    expect(h.members[0]).toMatchObject({ userId: 'hh-a', role: 'owner', isYou: true })
    expect(h.persons).toHaveLength(1)
    expect(h.persons[0].userId).toBe('hh-a')
    expect(h.persons[0].name).toBe('User hh-a')
    expect(h.locationSet).toBe(false)
    const again = await api('hh-a', 'GET', '/household')
    expect(again.id).toBe(h.id)
  })

  it('sets the location and reports today in its time zone', async () => {
    const h = await api('hh-loc', 'PATCH', '/household', {
      location: { lat: 31.78, lng: 35.22, timeZone: 'Asia/Jerusalem', israel: true },
    })
    expect(h.locationSet).toBe(true)
    expect(h.location.israel).toBe(true)
    const bad = await call(
      'PATCH',
      '/api/household',
      { location: { lat: 1, lng: 1, timeZone: 'Nowhere/Land', israel: false } },
      'hh-loc',
    )
    expect(bad.status).toBe(400)
    expect(((await bad.json()) as any).error.code).toBe('invalid')
  })

  it('scopes everything to the household: user B cannot read user A’s data', async () => {
    const date = await nextFriday('scope-a')
    const recipe = await api(
      'scope-a',
      'POST',
      '/recipes/import',
      { servings: 4, title: 'Secret kugel', ingredients: ['2 eggs'], steps: ['Bake'] },
      201,
    )
    const meal = await api(
      'scope-a',
      'POST',
      '/meals',
      { date, name: 'A dinner', items: [{ versionId: recipe.version.id }] },
      201,
    )
    const person = (await api('scope-a', 'GET', '/people')).household.people[0]
    await api('scope-a', 'POST', '/pantry', { name: 'milk', expiresOn: '2099-01-01' }, 201)

    for (const [method, path] of [
      ['GET', `/meals/${meal.meal.id}`],
      ['GET', `/meals/${meal.meal.id}/brief`],
      ['GET', `/meals/${meal.meal.id}/suggestions`],
      ['GET', `/versions/${recipe.version.id}`],
      ['GET', `/recipes/${recipe.version.recipeId}`],
      ['GET', `/people/${person.id}`],
    ] as const) {
      const res = await call(method, `/api${path}`, undefined, 'scope-b')
      expect(res.status, path).toBe(404)
    }
    expect((await api('scope-b', 'GET', '/recipes')).total).toBe(0)
    expect((await api('scope-b', 'GET', '/pantry')).items).toHaveLength(0)
    const cal = await api('scope-b', 'GET', '/calendar?days=14')
    expect(cal.days.flatMap((d: any) => d.meals)).toHaveLength(0)
    // B cannot put A's recipe on B's meal, nor A's person in B's meal.
    const bm = await api('scope-b', 'POST', '/meals', { date, name: 'B dinner' }, 201)
    expect(
      (
        await call(
          'PATCH',
          `/api/meals/${bm.meal.id}`,
          { addItems: [{ versionId: recipe.version.id }] },
          'scope-b',
        )
      ).status,
    ).toBe(404)
    expect(
      (await call('PATCH', `/api/meals/${bm.meal.id}`, { addPersonIds: [person.id] }, 'scope-b'))
        .status,
    ).toBe(404)
    expect(
      (await call('PATCH', `/api/meals/${meal.meal.id}`, { name: 'hijacked' }, 'scope-b')).status,
    ).toBe(404)
  })

  it('invites a member, who brings their recipes; leaving takes their own recipes along', async () => {
    const aRecipe = await api(
      'inv-a',
      'POST',
      '/recipes/import',
      { servings: 4, title: 'A soup', ingredients: ['1 onion'], steps: ['Boil'] },
      201,
    )
    const bRecipe = await api(
      'inv-b',
      'POST',
      '/recipes/import',
      { servings: 4, title: 'B cake', ingredients: ['2 eggs'], steps: ['Bake'] },
      201,
    )
    const invite = await api('inv-a', 'POST', '/household/invites', {}, 201)
    expect(invite.url).toMatch(/\/join\//)
    const preview = await api('inv-b', 'GET', `/invites/${invite.token}`)
    expect(preview.householdName).toMatch(/inv-a/)
    const joined = await api('inv-b', 'POST', `/invites/${invite.token}/accept`, {})
    expect(joined.joined).toBe(true)
    // The invite is single use.
    expect((await call('POST', `/api/invites/${invite.token}/accept`, {}, 'inv-c')).status).toBe(
      404,
    )

    const h = await api('inv-a', 'GET', '/household')
    expect(h.members.map((m: any) => m.userId).sort()).toEqual(['inv-a', 'inv-b'])
    expect(h.persons).toHaveLength(2)
    const titles = (await api('inv-a', 'GET', '/recipes')).results.map((r: any) => r.title).sort()
    expect(titles).toEqual(['A soup', 'B cake'])
    // The member can edit the owner's recipe (the household has full access).
    await api('inv-b', 'PUT', `/versions/${aRecipe.version.id}`, { servings: 4 })

    // B cannot leave as owner; A cannot leave without handing over; B leaves with their own recipe only.
    expect((await call('POST', '/api/household/leave', {}, 'inv-a')).status).toBe(403)
    await api('inv-b', 'POST', '/household/leave', {})
    const after = await api('inv-b', 'GET', '/recipes')
    expect(after.results.map((r: any) => r.title)).toEqual(['B cake'])
    expect((await api('inv-a', 'GET', '/recipes')).results.map((r: any) => r.title)).toEqual([
      'A soup',
    ])
    expect(bRecipe.version.id).toBeTruthy()
  })
})

describe('adding a contact household in one call', () => {
  it('creates the household, its people and their constraints together', async () => {
    const h = await api(
      'hh-batch',
      'POST',
      '/contacts',
      {
        name: 'The Levins',
        people: [
          {
            name: 'Dana Levin',
            constraints: [{ tagType: 'diet', tag: 'vegetarian', severity: 'flexible' }],
            rules: ['no_fish_meat'],
          },
          {
            name: 'Noa',
            isChild: true,
            age: 6,
            constraints: [{ tagType: 'allergen', tag: 'sesame' }],
          },
        ],
      },
      201,
    )
    expect(h.name).toBe('The Levins')
    expect(h.people.map((p: any) => p.name)).toEqual(['Dana Levin', 'Noa'])
    const noa = h.people[1]
    expect(noa.isChild).toBe(true)
    expect(noa.constraints).toMatchObject([
      { tagType: 'allergen', tag: 'sesame', severity: 'strict', kind: 'medical', source: 'host' },
    ])
    expect(h.people[0].rules).toMatchObject([{ rule: 'no_fish_meat' }])

    const all = await api('hh-batch', 'GET', '/people')
    expect(all.contacts.find((c: any) => c.id === h.id).people).toHaveLength(2)
  })

  it('writes nothing when one person is invalid', async () => {
    const before = (await api('hh-batch2', 'GET', '/people')).contacts.length
    await api(
      'hh-batch2',
      'POST',
      '/contacts',
      {
        name: 'The Cohens',
        people: [
          { name: 'Avi' },
          { name: 'Tali', constraints: [{ tagType: 'diet', tag: 'carnivore' }] },
        ],
      },
      400,
    )
    expect((await api('hh-batch2', 'GET', '/people')).contacts).toHaveLength(before)
  })

  it('saves a new person with constraints in one call', async () => {
    const p = await api(
      'hh-batch3',
      'POST',
      '/people',
      { name: 'Guest', constraints: [{ tagType: 'allergen', tag: 'peanut' }] },
      201,
    )
    expect(p.constraints).toHaveLength(1)
  })
})

describe('one household per user', () => {
  it('makes only one household when a first visit sends several requests at once', async () => {
    const all = await Promise.all(
      Array.from({ length: 8 }, () => api('race-a', 'GET', '/household')),
    )
    expect(new Set(all.map((h) => h.id)).size).toBe(1)
    const { n } = (await (env as unknown as { DB: D1Database }).DB.prepare(
      'SELECT count(*) AS n FROM households WHERE owner_user_id = ?',
    )
      .bind('race-a')
      .first<{ n: number }>())!
    expect(n).toBe(1)
  })

  it('lets someone who left join the same household again', async () => {
    const home = await api('re-owner', 'GET', '/household')
    const join = async () => {
      const invite = await api('re-owner', 'POST', '/household/invites', {}, 201)
      await api('re-member', 'POST', `/invites/${invite.token}/accept`, {})
    }
    await join()
    await api('re-member', 'POST', '/household/leave', {})
    await join()
    expect((await api('re-member', 'GET', '/household')).id).toBe(home.id)
  })
})

describe('someone added by name who then joins with an account', () => {
  const nut = { tagType: 'allergen', tag: 'peanut' }
  const join = async (owner: string, who: string, personId?: string | null) => {
    const invite = await api(owner, 'POST', '/household/invites', {}, 201)
    return call('POST', `/api/invites/${invite.token}/accept`, { personId }, who)
  }

  it('is offered as a match by name and merged on joining, keeping constraints, notes and meals', async () => {
    const date = await nextFriday('dup-a')
    const added = await api(
      'dup-a',
      'POST',
      '/people',
      { name: 'User', birthDate: '1990-01-02', constraints: [nut], rules: ['no_fish_meat'] },
      201,
    )
    await api('dup-a', 'POST', '/people', { name: 'Kid', isChild: true }, 201)
    await api('dup-a', 'POST', `/people/${added.id}/notes`, { text: 'Small portions' }, 201)
    const meal = await api(
      'dup-a',
      'POST',
      '/meals',
      { date, name: 'Dinner', personIds: [added.id] },
      201,
    )
    // They already entered the same allergy, and one more, about themselves.
    const self = (await api('dup-b', 'GET', '/people')).household.people[0]
    await api('dup-b', 'PUT', `/people/${self.id}/constraints`, {
      add: [nut, { tagType: 'allergen', tag: 'sesame' }],
    })

    const invite = await api('dup-a', 'POST', '/household/invites', {}, 201)
    const preview = await api('dup-b', 'GET', `/invites/${invite.token}`)
    expect(preview.people).toEqual([{ id: added.id, name: 'User' }])
    expect(preview.suggestedPersonId).toBe(added.id)
    await api('dup-b', 'POST', `/invites/${invite.token}/accept`, { personId: added.id })

    const people = (await api('dup-a', 'GET', '/people')).household.people
    expect(people).toHaveLength(3)
    const me = people.find((p: any) => p.userId === 'dup-b')
    expect(me.id).toBe(self.id)
    expect(me.birthDate).toBe('1990-01-02')
    expect(me.constraints.map((c: any) => c.tag).sort()).toEqual(['peanut', 'sesame'])
    expect(me.rules.map((r: any) => r.rule)).toEqual(['no_fish_meat'])
    expect(me.notes.map((n: any) => n.text)).toEqual(['Small portions'])
    const hosted = await api('dup-a', 'GET', `/meals/${meal.meal.id}/hosted`)
    const members = hosted.households[0].members
    expect(members.filter((m: any) => m.personId === self.id && m.present)).toHaveLength(1)
    expect(members.some((m: any) => m.personId === added.id)).toBe(false)
  })

  it('refuses a person who is not in the household, and joins nobody', async () => {
    const stranger = (await api('dup-x', 'GET', '/people')).household.people[0]
    const home = await api('dup-c', 'GET', '/household')
    expect((await join('dup-c', 'dup-d', stranger.id)).status).toBe(404)
    expect((await api('dup-d', 'GET', '/household')).id).not.toBe(home.id)
  })

  it('merges a duplicate that already exists, never losing the stricter constraint', async () => {
    const added = await api(
      'dup-e',
      'POST',
      '/people',
      { name: 'Rivka', constraints: [{ ...nut, severity: 'strict' }] },
      201,
    )
    expect((await join('dup-e', 'dup-f')).status).toBe(200)
    const account = (await api('dup-e', 'GET', '/people')).household.people.find(
      (p: any) => p.userId === 'dup-f',
    )
    await api('dup-e', 'PUT', `/people/${account.id}/constraints`, {
      add: [{ ...nut, severity: 'flexible' }],
    })
    // Both on one meal: they are one guest afterwards.
    const date = await nextFriday('dup-e')
    await api(
      'dup-e',
      'POST',
      '/meals',
      { date, name: 'Both', personIds: [added.id, account.id] },
      201,
    )
    // The entry with the account is the one that stays.
    await api('dup-e', 'POST', `/people/${account.id}/merge`, { intoPersonId: added.id }, 400)
    const merged = await api('dup-e', 'POST', `/people/${added.id}/merge`, {
      intoPersonId: account.id,
    })
    expect(merged.constraints.some((c: any) => c.severity === 'strict')).toBe(true)
    const people = (await api('dup-e', 'GET', '/people')).household.people
    expect(people.map((p: any) => p.userId).sort()).toEqual(['dup-e', 'dup-f'])
    // Another household cannot reach either of them.
    await api('dup-x', 'POST', `/people/${account.id}/merge`, { intoPersonId: added.id }, 404)
  })
})

describe('removing people and households', () => {
  it('lets only the owner remove a member, who keeps their own recipes and loses access', async () => {
    const home = await api('rm-a', 'GET', '/household')
    const invite = await api('rm-a', 'POST', '/household/invites', {}, 201)
    await api('rm-b', 'POST', `/invites/${invite.token}/accept`, {})
    const recipe = { servings: 4, title: 'B cake', ingredients: ['2 eggs'], steps: ['Bake'] }
    await api('rm-b', 'POST', '/recipes/import', recipe, 201)
    const wayBack = await api('rm-b', 'POST', '/household/invites', {}, 201)
    const date = await nextFriday('rm-a')
    const meal = await api('rm-a', 'POST', '/meals', { date, name: 'Dinner' }, 201)

    await api('rm-b', 'DELETE', '/household/members/rm-a', undefined, 403)
    await api('rm-a', 'DELETE', '/household/members/rm-a', undefined, 400)
    await api('rm-a', 'DELETE', '/household/members/nobody', undefined, 404)
    const after = await api('rm-a', 'DELETE', '/household/members/rm-b')
    expect(after.members.map((m: any) => m.userId)).toEqual(['rm-a'])
    expect(after.persons).toHaveLength(1)

    const theirs = await api('rm-b', 'GET', '/household')
    expect(theirs.id).not.toBe(home.id)
    expect(theirs.persons.map((p: any) => p.userId)).toEqual(['rm-b'])
    expect((await api('rm-b', 'GET', '/recipes')).total).toBe(1)
    expect((await call('GET', `/api/meals/${meal.meal.id}`, undefined, 'rm-b')).status).toBe(404)
    // An invite they made earlier does not let them back in.
    await api('rm-b', 'POST', `/invites/${wayBack.token}/accept`, {}, 404)
    // The meal can still be edited.
    const p = await api('rm-a', 'POST', '/people', { name: 'New' }, 201)
    await api('rm-a', 'PATCH', `/meals/${meal.meal.id}`, { addPersonIds: [p.id] })
  })

  it('removes a person and a contact household from meals too', async () => {
    const contact = await api(
      'rm-c',
      'POST',
      '/contacts',
      { name: 'The Levins', people: [{ name: 'Dana' }, { name: 'Avi' }] },
      201,
    )
    const [dana, avi] = contact.people
    const date = await nextFriday('rm-c')
    const meal = await api(
      'rm-c',
      'POST',
      '/meals',
      { date, name: 'Dinner', personIds: [dana.id, avi.id] },
      201,
    )
    await api('rm-c', 'DELETE', `/people/${dana.id}`)
    await api('rm-c', 'GET', `/people/${dana.id}`, undefined, 404)
    const kid = await api('rm-c', 'POST', '/people', { name: 'Kid' }, 201)
    await api('rm-c', 'PATCH', `/meals/${meal.meal.id}`, { addPersonIds: [kid.id] })

    await api('rm-x', 'DELETE', `/contacts/${contact.id}`, undefined, 404)
    await api('rm-c', 'DELETE', `/contacts/${contact.id}`)
    expect((await api('rm-c', 'GET', '/people')).contacts).toHaveLength(0)
    await api('rm-c', 'GET', `/people/${avi.id}`, undefined, 404)
    const hosted = await api('rm-c', 'GET', `/meals/${meal.meal.id}/hosted`)
    expect(hosted.households.map((h: any) => h.isHost)).toEqual([true])
    // Your own household is not a contact.
    const home = await api('rm-c', 'GET', '/household')
    await api('rm-c', 'DELETE', `/contacts/${home.id}`, undefined, 404)
  })
})
