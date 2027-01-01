/**
 * Shopping ticks waiting to reach the server. A tick is saved on the device the moment it is made, sent at once, and
 * sent again until the server has it: a supermarket with no signal, or closing the app, loses nothing. Until then it
 * is laid over whatever list the server sends, so a refresh never undoes it.
 *
 * This file is the plain logic (tested in `ticks.test.ts`); `useTicks.ts` gives it storage, the network and the cache.
 */
export interface Tick {
  key: string
  checked: boolean
}
interface Waiting {
  checked: boolean
  /** When it was made. */
  at: number
  /** Which change this is: a line ticked and unticked while the first was being sent must still send the second. */
  n: number
}

export interface TickDeps {
  send: (ticks: Tick[]) => Promise<unknown>
  load: () => Promise<string | null>
  save: (text: string | null) => Promise<unknown>
  /** The server refused this for good (the line is gone, say): not worth sending again. */
  isFinal: (error: unknown) => boolean
  /** Some ticks reached the server. */
  onSent?: () => void
  /** Ticks were given up on, so what is on screen may be wrong. */
  onDropped?: () => void
  now?: () => number
  wait?: (ms: number, fn: () => void) => () => void
}

const RETRY_MS = [1000, 2000, 5000, 15_000, 30_000]
/** Ticks from a shop this long ago say nothing about today's list. */
const OLD_MS = 2 * 24 * 60 * 60 * 1000
/** An answer to a request made before the tick landed can be this late, and still show the line as it was. */
const SETTLE_MS = 15_000

export function createTicks(deps: TickDeps) {
  const now = deps.now ?? Date.now
  const wait =
    deps.wait ??
    ((ms, fn) => {
      const t = setTimeout(fn, ms)
      return () => clearTimeout(t)
    })
  const waiting = new Map<string, Waiting>()
  /** Lines changed since the app started: newer than anything saved. */
  const touched = new Set<string>()
  const settled = new Map<string, { checked: boolean; at: number }>()
  let n = 0
  let sending = false
  let fails = 0
  let cancelRetry: (() => void) | null = null
  /** Bumped by `reset`, so a send from before a sign-out cannot touch what comes after. */
  let era = 0
  /** What the last run left has been read: until then, saving would write over it. */
  let loaded = false
  let loading: Promise<void> | null = null

  const persist = async () => {
    if (!loaded) return
    const rows = [...waiting].map(([key, w]) => [key, w.checked, w.at])
    await deps.save(rows.length ? JSON.stringify(rows) : null).catch(() => {})
  }

  async function load() {
    const mine = era
    const text = await deps.load().catch(() => null)
    if (mine !== era) return
    try {
      for (const [key, checked, at] of JSON.parse(text ?? '[]') as [string, boolean, number][])
        if (!touched.has(key) && now() - at < OLD_MS) waiting.set(key, { checked, at, n: ++n })
    } catch {
      // Unreadable: nothing to send.
    }
    loaded = true
    await persist()
  }
  /** Ticks left from the last time the app ran. */
  const restore = async () => {
    if (!loaded) await (loading ??= load())
    await flush()
  }

  const done = (batch: [string, Waiting][], ok: boolean) => {
    for (const [key, w] of batch) {
      if (waiting.get(key)?.n === w.n) waiting.delete(key)
      if (ok) settled.set(key, { checked: w.checked, at: now() })
    }
    void persist()
  }

  async function flush(): Promise<void> {
    cancelRetry?.()
    cancelRetry = null
    if (sending || !waiting.size) return
    sending = true
    const mine = era
    const batch = [...waiting]
    const ticks = (b: [string, Waiting][]) => b.map(([key, w]) => ({ key, checked: w.checked }))
    let sent = false
    let dropped = false
    let failed = false
    try {
      await deps.send(ticks(batch))
      if (mine === era) done(batch, true)
      sent = true
    } catch (e) {
      if (!deps.isFinal(e)) failed = true
      else
        // One bad line refuses the whole batch: send them one by one and drop only the bad one.
        for (const one of batch) {
          if (mine !== era) break
          try {
            if (batch.length > 1) await deps.send(ticks([one]))
            else throw e
            if (mine === era) done([one], true)
            sent = true
          } catch (e2) {
            if (!deps.isFinal(e2)) {
              failed = true
              break
            }
            if (mine === era) done([one], false)
            dropped = true
          }
        }
    } finally {
      sending = false
    }
    if (mine !== era) return
    if (sent) deps.onSent?.()
    if (dropped) deps.onDropped?.()
    if (failed) {
      cancelRetry = wait(RETRY_MS[Math.min(fails++, RETRY_MS.length - 1)], () => void flush())
      return
    }
    fails = 0
    // Ticked while that was on its way.
    if (waiting.size) void flush()
  }

  return {
    add(key: string, checked: boolean) {
      waiting.set(key, { checked, at: now(), n: ++n })
      touched.add(key)
      settled.delete(key)
      if (loaded) void persist()
      else void restore()
      void flush()
    },
    flush,
    restore,
    /** Someone else is signed in, or nobody: forget these here. They stay saved for the account they belong to. */
    reset() {
      era++
      cancelRetry?.()
      cancelRetry = null
      waiting.clear()
      touched.clear()
      settled.clear()
      fails = 0
      loaded = false
      loading = null
    },
    pending: () => waiting.size,
    /** The server's lines as they will be once every tick has landed. `askedAt`: when the request went out. */
    over<T extends { id: string; checked: boolean }>(lines: T[], askedAt: number): T[] {
      for (const [key, s] of settled) if (now() - s.at > SETTLE_MS) settled.delete(key)
      if (!waiting.size && !settled.size) return lines
      return lines.map((l) => {
        const s = settled.get(l.id)
        const checked = waiting.get(l.id)?.checked ?? (s && s.at >= askedAt ? s.checked : l.checked)
        return checked === l.checked ? l : { ...l, checked }
      })
    },
  }
}
