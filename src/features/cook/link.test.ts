import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { TimerOp, TimersView } from '@/lib/api/types'
import { addTime, newTimer, pauseTimer, startTimer } from '@tavshil/core/src/cook'

import { createLink, remoteLabel, type LinkHost } from './link'
import type { CookTimerEntry } from './timers'

const MIN = 60_000
const blank = (label = 'Rice'): CookTimerEntry => ({
  ...newTimer({ versionId: 'v1', stepIndex: 2, label, totalSec: 600 }),
  recipeTitle: 'Pilaf',
  scale: 1,
})

/** An app with one cook timer, and a Sync Timers that has the phone. */
function setup() {
  let entries: CookTimerEntry[] = []
  let ids = 0
  const world = {
    linked: true,
    down: false,
    phone: 'iPhone' as string | null,
    remote: [] as TimersView['timers'],
    sent: [] as TimerOp[],
    get entry() {
      return entries[0]
    },
    /** What `change` in timers.ts does. */
    change(next: CookTimerEntry) {
      entries = [link.stands(next)]
    },
    drop() {
      entries = []
    },
  }
  const view = (): TimersView =>
    world.linked
      ? { linked: true, timers: world.remote.map((t) => ({ ...t })) }
      : { linked: false, timers: [] }
  const reach = async () => {
    await Promise.resolve()
    if (world.down) throw new Error('no signal')
  }
  const host: LinkHost = {
    now: Date.now,
    signedIn: () => true,
    newId: () => `ID${++ids}`,
    entries: () => entries,
    phoneName: () => world.phone,
    async list() {
      await reach()
      return view()
    },
    async send(op) {
      await reach()
      world.sent.push(op)
      const t = world.remote.find((x) => x.id === op.id)
      const unset = [{ name: 'iPhone', isSet: false }]
      if (op.op === 'start' && world.linked) {
        const { id, label, totalSec, endsAt } = op
        world.remote.push({ id, label, totalSec, endsAt, leftSec: 0, rings: true, phones: unset })
      }
      if (t && op.op === 'set')
        Object.assign(t, {
          totalSec: op.set.totalSec,
          endsAt: op.set.endsAt ?? null,
          leftSec: op.set.leftSec ?? 0,
          phones: unset,
        })
      if (op.op === 'cancel' || op.op === 'dismiss')
        world.remote = world.remote.filter((x) => x !== t)
      return view()
    },
    canRetry: () => true,
    update: (e) => {
      entries = entries.map((x) => (x.id === e.id ? e : x))
    },
    remove: () => world.drop(),
  }
  const link = createLink(host)
  const setAlarm = () => world.remote.forEach((t) => (t.phones = [{ name: 'iPhone', isSet: true }]))
  return { world, link, setAlarm }
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => vi.useFakeTimers({ now: 1_800_000_000_000 }))
afterEach(() => vi.useRealTimers())

describe('link', () => {
  it('rings here until Sync Timers has set the alarm on this phone', async () => {
    const { world, setAlarm } = setup()
    world.change(startTimer(blank(), Date.now()) as CookTimerEntry)
    await pass(10)
    expect(world.sent).toMatchObject([{ op: 'start', id: 'ID1', label: 'Rice', totalSec: 600 }])
    expect(world.entry).toMatchObject({ remoteId: 'ID1', quiet: false })
    setAlarm()
    await pass(1_500)
    expect(world.entry.quiet).toBe(true)
    // More time means a new alarm, so ring here again until that one is set.
    world.change({ ...world.entry, ...addTime(world.entry, Date.now(), 60) })
    expect(world.entry.quiet).toBe(false)
  })

  it('keeps ringing here if another device, not this one, set its alarm', async () => {
    const { world } = setup()
    world.change(startTimer(blank(), Date.now()) as CookTimerEntry)
    await pass(10)
    world.remote[0].phones = [{ name: 'iPad', isSet: true }]
    await pass(5_000)
    expect(world.entry.quiet).toBe(false)
    // Nor in a browser, whatever the phones say.
    world.phone = null
    world.remote[0].phones = [{ name: 'iPhone', isSet: true }]
    await pass(5_000)
    expect(world.entry.quiet).toBe(false)
  })

  it('leaves the timer alone, and stops asking, without Sync Timers', async () => {
    const { world, link } = setup()
    world.linked = false
    world.change(startTimer(blank(), Date.now()) as CookTimerEntry)
    await pass(60_000)
    expect(world.entry).toMatchObject({ remoteId: undefined, quiet: false })
    link.ended(world.entry)
    await pass(60_000)
    expect(world.sent.length).toBe(1)
  })

  it('takes a pause, more time and a new name from the other app', async () => {
    const { world } = setup()
    world.change(startTimer(blank(), Date.now()) as CookTimerEntry)
    await pass(10)
    Object.assign(world.remote[0], { endsAt: null, leftSec: 300, totalSec: 660, label: 'Basmati' })
    await pass(5_000)
    expect(world.entry).toMatchObject({
      endsAt: null,
      leftSec: 300,
      totalSec: 660,
      label: 'Basmati',
    })
  })

  it('goes away when it is cancelled, or its ring is stopped, there', async () => {
    const { world } = setup()
    world.change(startTimer(blank(), Date.now()) as CookTimerEntry)
    await pass(10)
    world.remote = []
    await pass(5_000)
    expect(world.entry).toBeUndefined()

    world.change(startTimer(blank(), Date.now()) as CookTimerEntry)
    await pass(10 * MIN + 100)
    world.remote = []
    await pass(5_000)
    expect(world.entry).toBeUndefined()
  })

  it('goes away when this person stops its ring there while it still rings for others', async () => {
    const { world } = setup()
    world.change(startTimer(blank(), Date.now()) as CookTimerEntry)
    await pass(10 * MIN + 100)
    expect(world.entry).toBeDefined()
    world.remote[0].rings = false
    await pass(5_000)
    expect(world.entry).toBeUndefined()
  })

  it('stays, to be restarted, when its ring is stopped here', async () => {
    const { world, link } = setup()
    world.change(startTimer(blank(), Date.now()) as CookTimerEntry)
    await pass(10 * MIN + 100)
    link.dismissed(world.entry)
    await pass(10_000)
    expect(world.sent.map((o) => o.op)).toEqual(['start', 'dismiss'])
    expect(world.entry.remoteId).toBeUndefined()
  })

  it('starts a new one if it ended there just before it got more time here', async () => {
    const { world } = setup()
    world.change(startTimer(blank(), Date.now()) as CookTimerEntry)
    await pass(10)
    world.remote = []
    world.change({ ...world.entry, ...addTime(world.entry, Date.now(), 60) })
    await pass(10)
    expect(world.sent.map((o) => o.op)).toEqual(['start', 'set', 'start'])
    expect(world.entry.remoteId).toBe('ID2')
    expect(world.remote).toMatchObject([{ id: 'ID2', endsAt: world.entry.endsAt }])
  })

  it('sends what was done without signal later, in order, and never undoes it meanwhile', async () => {
    const { world } = setup()
    world.down = true
    world.change(startTimer(blank(), Date.now()) as CookTimerEntry)
    await pass(20_000)
    world.change({ ...world.entry, ...pauseTimer(world.entry, Date.now()) })
    expect(world.entry).toMatchObject({ endsAt: null, leftSec: 580 })
    world.down = false
    await pass(5_000)
    expect(world.sent.map((o) => o.op)).toEqual(['start', 'set'])
    expect(world.remote[0]).toMatchObject({ endsAt: null, leftSec: 580 })
    expect(world.entry).toMatchObject({ endsAt: null, leftSec: 580 })
  })

  it('cancels one still going, and only stops the ring of one that is up', async () => {
    const { world, link } = setup()
    world.change(startTimer(blank(), Date.now()) as CookTimerEntry)
    await pass(10)
    link.ended(world.entry)
    world.drop()
    await pass(10)
    world.change(startTimer(blank(), Date.now()) as CookTimerEntry)
    await pass(10 * MIN + 100)
    link.ended(world.entry)
    world.drop()
    await pass(10)
    expect(world.sent.map((o) => o.op)).toEqual(['start', 'cancel', 'start', 'dismiss'])
  })

  it('names a step by its recipe', () => {
    expect(remoteLabel(blank('Step 3'))).toBe('Pilaf, step 3')
    expect(remoteLabel(blank('Rest the dough'))).toBe('Rest the dough')
  })
})
