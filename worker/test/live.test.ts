import { afterEach, describe, expect, it } from 'vitest'

import worker from '../index'
import { topicsOfOperation, topicsOfTool } from '../live'
import { operations } from '../api/ops'
import { TOOLS } from '../mcp-tools'
import { ORIGIN, api, call, sign, testEnv, tool } from './helpers'

const open: WebSocket[] = []
afterEach(() => open.splice(0).forEach((ws) => ws.close()))

const b64 = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

const connect = (who: string | null, client = '') =>
  worker.fetch(
    new Request(`${ORIGIN}/api/live?client=${client}`, {
      headers: {
        upgrade: 'websocket',
        // As a browser sends it.
        origin: 'http://localhost:8081',
        'sec-websocket-protocol': who ? `tavshil.live, token.${b64(who)}` : 'tavshil.live',
      },
    }),
    testEnv,
  )

/** An open app: what it has been told, and a way to wait for the next thing. */
async function app(who: string, client = '') {
  const res = await connect(who, client)
  expect(res.status).toBe(101)
  expect(res.headers.get('sec-websocket-protocol')).toBe('tavshil.live')
  const ws = res.webSocket!
  ws.accept()
  open.push(ws)
  const got: string[][] = []
  let closed: number | null = null
  ws.addEventListener('message', (e) => got.push(JSON.parse(e.data as string).topics))
  ws.addEventListener('close', (e) => (closed = e.code))
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 100 && !done(); i++) await new Promise((r) => setTimeout(r, 20))
    expect(done()).toBe(true)
  }
  return {
    got,
    next: () => until(() => got.length > 0).then(() => got.shift()!),
    closed: () => until(() => closed !== null).then(() => closed),
  }
}

describe('live updates', () => {
  it('needs a session', async () => {
    expect((await connect(null)).status).toBe(401)
    expect((await connect('expired')).status).toBe(401)
    expect((await call('GET', '/api/live', undefined, 'live-a')).status).toBe(426)
  })

  it('tells the other open apps what changed, not the one that changed it, nor another household', async () => {
    await api('live-b', 'GET', '/household')
    const phone = await app('live-b', 'phone')
    const laptop = await app('live-b', 'laptop')
    const stranger = await app('live-c')
    await worker.fetch(
      new Request(`${ORIGIN}/api/shopping`, {
        method: 'PATCH',
        headers: {
          authorization: 'Bearer live-b',
          'content-type': 'application/json',
          'x-tavshil-client': 'phone',
        },
        body: JSON.stringify({ addManual: ['tin foil'], reply: 'none' }),
      }),
      testEnv,
    )
    expect(await laptop.next()).toEqual(['shopping'])
    expect(phone.got).toEqual([])
    expect(stranger.got).toEqual([])
  })

  it('hears about changes made by the AI', async () => {
    await api('live-d', 'GET', '/household')
    const phone = await app('live-d')
    await tool(await sign('live-d'), 'update_shopping_list', { addManual: ['napkins'] })
    expect(await phone.next()).toEqual(['shopping'])
    await tool(await sign('live-d'), 'get_shopping_list')
    expect(phone.got).toEqual([])
  })

  it('moves a joiner’s other devices to the household they joined, and tells its members', async () => {
    const invite = await api('live-e', 'POST', '/household/invites', {}, 201)
    const host = await app('live-e')
    await api('live-f', 'GET', '/household')
    const joiner = await app('live-f')
    const token = (invite.token ?? invite.url.split('/').at(-1)) as string
    await api('live-f', 'POST', `/invites/${token}/accept`, {})
    expect(await joiner.closed()).toBe(4001)
    expect(await host.next()).toContain('people')
  })

  it('has topics for every write that other screens show', () => {
    const quiet = new Set(['Account', 'Timers'])
    for (const op of operations)
      if (op.scope === 'write' && !quiet.has(op.tag))
        expect(topicsOfOperation(op).length, op.id).toBeGreaterThan(0)
    for (const t of TOOLS)
      if (!t.readOnly && !/timer/.test(t.name))
        expect(topicsOfTool(t.name).length, t.name).toBeGreaterThan(0)
  })
})

describe('while the database is being moved', () => {
  const frozen = { ...testEnv, READ_ONLY: '1' }
  const as = (method: string, path: string, body?: unknown) =>
    worker.fetch(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: { authorization: 'Bearer live-g', 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      frozen,
    )

  it('reads work and writes are refused', async () => {
    await api('live-g', 'GET', '/household')
    expect((await as('GET', '/api/shopping')).status).toBe(200)
    const res = await as('PATCH', '/api/shopping', { addManual: ['milk'] })
    expect(res.status).toBe(503)
    expect(((await res.json()) as any).error.code).toBe('moving')
    expect((await api('live-g', 'GET', '/shopping')).lines).toEqual([])
  })
})

describe('light answers', () => {
  it('ticks lines without sending the list back', async () => {
    await api('light-a', 'PATCH', '/shopping', { addManual: ['tin foil', 'napkins'] })
    const { lines } = await api('light-a', 'GET', '/shopping')
    const check = lines.map((l: any) => ({ key: l.key, checked: true }))
    expect(await api('light-a', 'PATCH', '/shopping', { check, reply: 'none' })).toEqual({
      ok: true,
    })
    const after = await api('light-a', 'GET', '/shopping')
    expect(after.lines.map((l: any) => l.checked)).toEqual([true, true])
    await api('light-a', 'PATCH', '/shopping', { check: [{ key: 'ing:nope', checked: true }] }, 404)
  })

  it('gives a recipe with its history and reactions, and says when it last changed', async () => {
    const saved = await api(
      'light-b',
      'POST',
      '/recipes',
      {
        recipeTitle: 'Kugel',
        servings: 6,
        course: 'side',
        ingredients: [{ text: '5 potatoes' }],
        steps: ['Grate.'],
      },
      201,
    )
    const { recipeId, id } = saved.version
    const me = (await api('light-b', 'GET', '/people')).household.people[0]
    await api('light-b', 'PUT', `/versions/${id}/reactions`, { personId: me.id, reaction: 'like' })
    const plain = await api('light-b', 'GET', `/recipes/${recipeId}`)
    expect(plain.versions[0].history).toBeUndefined()
    const full = await api('light-b', 'GET', `/recipes/${recipeId}?activity=true`)
    expect(full.versions[0].history).toHaveLength(1)
    expect(full.versions[0].reactions).toMatchObject([{ personId: me.id, reaction: 'like' }])

    const stamp = async () => (await api('light-b', 'GET', '/recipes')).results[0].changedAt
    const before = await stamp()
    await new Promise((r) => setTimeout(r, 5))
    await api('light-b', 'PUT', `/versions/${id}`, { tags: ['pareve'] })
    expect(await stamp()).toBeGreaterThan(before)
  })
})
