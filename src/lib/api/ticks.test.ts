import { describe, expect, it, vi } from 'vitest'

import { createTicks, type Tick } from './ticks'

class Gone extends Error {}

function setup(send: (t: Tick[]) => Promise<unknown>, stored: string | null = null) {
  let disk = stored
  let clock = 1000
  const timers: (() => void)[] = []
  const onSent = vi.fn()
  const onDropped = vi.fn()
  const ticks = createTicks({
    send,
    load: async () => disk,
    save: async (t) => {
      disk = t
    },
    isFinal: (e) => e instanceof Gone,
    onSent,
    onDropped,
    now: () => clock,
    wait: (_ms, fn) => {
      timers.push(fn)
      return () => timers.splice(timers.indexOf(fn), 1)
    },
  })
  return {
    ticks,
    onSent,
    onDropped,
    disk: () => disk,
    at: (t: number) => (clock = t),
    retry: () => timers.shift()?.(),
    waiting: () => timers.length,
  }
}
const settle = () => new Promise((r) => setTimeout(r, 0))
const line = (id: string, checked = false) => ({ id, checked })

describe('shopping ticks', () => {
  it('sends at once and forgets what has landed', async () => {
    const send = vi.fn(async () => {})
    const t = setup(send)
    t.ticks.add('milk', true)
    await settle()
    expect(send).toHaveBeenCalledWith([{ key: 'milk', checked: true }])
    expect(t.disk()).toBeNull()
    expect(t.onSent).toHaveBeenCalledOnce()
  })

  it('keeps trying with no signal, and shows the tick over a refreshed list meanwhile', async () => {
    let online = false
    const send = vi.fn(async () => {
      if (!online) throw new Error('network')
    })
    const t = setup(send)
    t.ticks.add('milk', true)
    await settle()
    expect(t.ticks.pending()).toBe(1)
    expect(t.disk()).toBe('[["milk",true,1000]]')
    expect(t.ticks.over([line('milk'), line('eggs')], 2000)).toEqual([
      line('milk', true),
      line('eggs'),
    ])
    online = true
    t.retry()
    await settle()
    expect(t.ticks.pending()).toBe(0)
    expect(t.waiting()).toBe(0)
  })

  it('sends ticks left from the last run, without undoing a newer one', async () => {
    const send = vi.fn(async (_: Tick[]) => {})
    const t = setup(send, '[["milk",true,900],["eggs",true,900]]')
    t.ticks.add('milk', false)
    await t.ticks.restore()
    await settle()
    const last = new Map(send.mock.calls.flatMap(([b]) => b.map((x) => [x.key, x.checked])))
    expect(Object.fromEntries(last)).toEqual({ milk: false, eggs: true })
  })

  it('sends a change made while the first was on its way', async () => {
    const go: (() => void)[] = []
    const send = vi.fn((_: Tick[]) => new Promise<void>((r) => go.push(r)))
    const t = setup(send)
    t.ticks.add('milk', true)
    t.ticks.add('milk', false)
    go.shift()!()
    await settle()
    expect(send.mock.calls.map(([b]) => b[0].checked)).toEqual([true, false])
    go.shift()!()
    await settle()
    expect(t.ticks.pending()).toBe(0)
  })

  it('drops only the line that is gone', async () => {
    const landed: string[] = []
    const t = setup(async (b) => {
      if (b.some((x) => x.key === 'gone')) throw new Gone()
      landed.push(...b.map((x) => x.key))
    }, '[["gone",true,900],["milk",true,900],["eggs",true,900]]')
    await t.ticks.restore()
    await settle()
    expect(landed).toEqual(['milk', 'eggs'])
    expect(t.ticks.pending()).toBe(0)
    expect(t.onDropped).toHaveBeenCalledOnce()
  })

  it('ignores an answer older than the tick, and believes a newer one', async () => {
    const t = setup(async () => {})
    t.at(5000)
    t.ticks.add('milk', true)
    await settle()
    expect(t.ticks.over([line('milk')], 4900)[0].checked).toBe(true)
    // Unticked on another phone since.
    expect(t.ticks.over([line('milk')], 5100)[0].checked).toBe(false)
  })

  it('lets go of ticks from a shop days ago', async () => {
    const send = vi.fn(async () => {})
    const t = setup(send, '[["milk",true,1000]]')
    t.at(1000 + 3 * 24 * 60 * 60 * 1000)
    await t.ticks.restore()
    expect(send).not.toHaveBeenCalled()
    expect(t.disk()).toBeNull()
  })

  it('forgets everything on sign-out, even with one on its way', async () => {
    let land = () => {}
    const t = setup(() => new Promise<void>((r) => (land = r)))
    t.ticks.add('milk', true)
    t.ticks.reset()
    land()
    await settle()
    expect(t.onSent).not.toHaveBeenCalled()
    expect(t.ticks.over([line('milk')], 0)[0].checked).toBe(false)
  })
})
