import { beforeEach, describe, expect, it } from 'vitest'

import type { TimersBinding } from '../services/timers'
import { api, call, sign, testEnv, tool } from './helpers'

const MIN = 60_000
/** A stand-in for the Timers Worker: "ari" has the app on a phone, nobody else does. */
let held: any[] = []
let ops: any[] = []
const fake: TimersBinding = {
  async list(user) {
    return user === 'ari' ? { now: Date.now(), timers: held.map((t) => ({ ...t })) } : null
  },
  async act(user, op: any) {
    if (user !== 'ari') return null
    ops.push(op)
    if (op.op === 'start') {
      if (op.endsAt <= Date.now()) return { refused: 'over', message: 'That timer already ended.' }
      const { id, label, total, endsAt } = op
      held.push({ id, label, total, endsAt, left: null, rings: true, phones: [] })
    }
    const t = held.find((x) => x.id === op.id)
    if (t && op.op === 'time')
      Object.assign(t, { total: op.total, endsAt: op.endsAt ?? null, left: op.left ?? null })
    if (t && op.op === 'label') t.label = op.label
    if (op.op === 'cancel' || op.op === 'dismiss') held = held.filter((x) => x !== t)
    return fake.list(user)
  },
}

beforeEach(() => {
  held = []
  ops = []
  testEnv.TIMERS = fake
})

describe('timers', () => {
  it('does nothing for someone without Sync Timers, or with no binding', async () => {
    expect(await api('gil', 'POST', '/timers', { label: 'Rice', totalSec: 60 })).toEqual({
      linked: false,
      timers: [],
    })
    delete testEnv.TIMERS
    expect(await api('ari', 'GET', '/timers')).toEqual({ linked: false, timers: [] })
  })

  it('starts, pauses, resumes, adds time, renames and cancels', async () => {
    const id = crypto.randomUUID()
    const one = async (body: object) =>
      (await api('ari', 'PATCH', `/timers/${id}`, body)).timers[0] as any
    const { timers } = await api('ari', 'POST', '/timers', { id, label: 'Rice', totalSec: 600 })
    expect(timers).toMatchObject([{ id: id.toUpperCase(), status: 'running', leftSec: 600 }])
    expect(await one({ action: 'pause' })).toMatchObject({ status: 'paused', leftSec: 600 })
    // Paused stays paused when it gets more time.
    expect(await one({ addSec: 60 })).toMatchObject({
      status: 'paused',
      leftSec: 660,
      totalSec: 660,
    })
    expect(await one({ action: 'resume' })).toMatchObject({ status: 'running', leftSec: 660 })
    expect(await one({ addSec: -60 })).toMatchObject({ status: 'running', leftSec: 600 })
    expect(await one({ label: 'Basmati' })).toMatchObject({ label: 'Basmati', status: 'running' })
    expect((await api('ari', 'DELETE', `/timers/${id}`)).timers).toEqual([])
    // Already over: not an error.
    expect(await api('ari', 'PATCH', `/timers/${id}`, { action: 'pause' })).toEqual({
      linked: true,
      timers: [],
    })
  })

  it('passes on exact times from the app, and which ring was stopped', async () => {
    const id = crypto.randomUUID()
    const endsAt = Date.now() + 5 * MIN
    await api('ari', 'POST', '/timers', { id, label: 'Rice', totalSec: 600, endsAt, at: 5 })
    expect(ops[0]).toMatchObject({ op: 'start', at: 5, endsAt, total: 600_000 })
    await api('ari', 'PATCH', `/timers/${id}`, { set: { totalSec: 600, leftSec: 90, at: 7 } })
    expect(ops[1]).toEqual({
      op: 'time',
      id: id.toUpperCase(),
      at: 7,
      total: 600_000,
      left: 90_000,
    })
    await api('ari', 'PATCH', `/timers/${id}`, { action: 'dismiss', endsAt })
    expect(ops[2]).toEqual({ op: 'dismiss', id: id.toUpperCase(), endsAt })
    await api('ari', 'PATCH', `/timers/${id}`, { set: { totalSec: 600 } }, 400)
  })

  it('says why when a timer is refused or the timer server is down', async () => {
    const late = { label: 'Rice', totalSec: 60, endsAt: Date.now() - 1 }
    expect((await api('ari', 'POST', '/timers', late, 409)).error.code).toBe('timer_over')
    testEnv.TIMERS = { ...fake, list: () => Promise.reject(new Error('down')) }
    expect((await api('ari', 'GET', '/timers', undefined, 502)).error.code).toBe('timers_down')
    expect((await call('GET', '/api/timers')).status).toBe(401)
  })

  it('works from the person’s AI', async () => {
    const ari = await sign('ari')
    const started = await tool(ari, 'start_timer', { label: 'Eggs', minutes: 7.5 })
    expect(started.data.timers ?? started.data.data?.timers).toMatchObject([
      { label: 'Eggs', totalSec: 450 },
    ])
    const { id } = held[0]
    await tool(ari, 'change_timer', { id, action: 'add_time', minutes: 1 })
    expect(held[0].total).toBe(510_000)
    expect((await tool(ari, 'change_timer', { id, action: 'add_time' })).isError).toBe(true)
    await tool(ari, 'change_timer', { id, action: 'cancel' })
    expect(held).toEqual([])
    expect((await tool(await sign('gil'), 'get_timers')).text).toContain('Sync Timers')
  })
})
