// Timers live in Sync Timers (timers.baderech.app, the BeezyWorks `Timers` repo), which rings them on people's phones.
// Its Worker trusts this one over a service binding, so a user id is enough, and shows it only timers made in Tavshil.
// Nothing about a timer is stored here.
import { ApiError, type Actor } from './ctx'

interface RemoteTimer {
  id: string
  label: string
  /** Milliseconds. */
  total: number
  endsAt: number | null
  left: number | null
  rings: boolean
  phones: { name: string; isSet: boolean }[]
}
type Answer = { now: number; timers: RemoteTimer[] } | { refused: string; message: string } | null

/** `TavshilTimers` in the Timers Worker. Null means the person has no phone with Sync Timers. */
export interface TimersBinding {
  list(userId: string): Promise<Answer>
  act(userId: string, op: Record<string, unknown>): Promise<Answer>
}

export interface TimerView {
  id: string
  label: string
  totalSec: number
  /** Epoch ms when it rings; null while paused. */
  endsAt: number | null
  leftSec: number
  status: 'running' | 'paused' | 'done'
  /** Still to ring (or ringing) for this person: false once they stopped it. */
  rings: boolean
  /** Their phones, and whether each has set its alarm. */
  phones: { name: string; isSet: boolean }[]
}
export interface TimersView {
  /** False: they don't have Sync Timers on a phone, so nothing was started or changed. */
  linked: boolean
  timers: TimerView[]
}

export interface TimerChange {
  label?: string
  action?: 'pause' | 'resume' | 'dismiss'
  addSec?: number
  /** For `dismiss`: the ring being stopped, so one that got more time since is left alone. */
  endsAt?: number
  /** Exactly how it should stand, from a client that keeps its own clock. */
  set?: { totalSec: number; endsAt?: number; leftSec?: number; at?: number }
}

async function ask(call: (() => Promise<Answer>) | undefined): Promise<TimersView> {
  if (!call) return { linked: false, timers: [] }
  let answer: Answer
  try {
    answer = await call()
  } catch (e) {
    console.error('timers', e instanceof Error ? e.message : e)
    throw new ApiError(502, 'timers_down', 'Sync Timers is not answering. Try again in a minute.')
  }
  if (!answer) return { linked: false, timers: [] }
  if ('refused' in answer) throw new ApiError(409, `timer_${answer.refused}`, answer.message)
  const { now } = answer
  return {
    linked: true,
    timers: answer.timers.map((t) => ({
      id: t.id,
      label: t.label,
      totalSec: Math.round(t.total / 1000),
      endsAt: t.endsAt,
      leftSec: Math.max(0, Math.ceil((t.endsAt === null ? (t.left ?? 0) : t.endsAt - now) / 1000)),
      status: t.endsAt === null ? 'paused' : t.endsAt <= now ? 'done' : 'running',
      rings: t.rings,
      phones: t.phones,
    })),
  }
}

type Remote = TimersBinding | undefined

export const getTimers = (remote: Remote, actor: Actor) =>
  ask(remote && (() => remote.list(actor.userId)))

export function startTimer(
  remote: Remote,
  actor: Actor,
  input: { id?: string; label: string; totalSec: number; endsAt?: number; at?: number },
) {
  const now = Date.now()
  const total = input.totalSec * 1000
  return ask(
    remote &&
      (() =>
        remote.act(actor.userId, {
          op: 'start',
          id: (input.id ?? crypto.randomUUID()).toUpperCase(),
          at: input.at ?? now,
          label: input.label,
          total,
          endsAt: input.endsAt ?? now + total,
        })),
  )
}

/** One that has ended is not an error: it is just not in the list that comes back. */
export async function changeTimer(
  remote: Remote,
  actor: Actor,
  timerId: string,
  change: TimerChange,
): Promise<TimersView> {
  const id = timerId.toUpperCase()
  const act = (op: Record<string, unknown>) =>
    ask(remote && (() => remote.act(actor.userId, { ...op, id })))
  let view: TimersView | undefined
  if (change.label !== undefined) view = await act({ op: 'label', label: change.label })
  if (change.set) {
    const { totalSec, endsAt, leftSec, at } = change.set
    const stands = endsAt === undefined ? { left: leftSec! * 1000 } : { endsAt }
    return act({ op: 'time', at: at ?? Date.now(), total: totalSec * 1000, ...stands })
  }
  if (change.action === undefined && change.addSec === undefined)
    return view ?? getTimers(remote, actor)

  view ??= await getTimers(remote, actor)
  const t = view.timers.find((x) => x.id === id)
  if (!t) return view
  if (change.action === 'dismiss') {
    const endsAt = change.endsAt ?? t.endsAt
    return endsAt === null ? view : act({ op: 'dismiss', endsAt })
  }
  const now = Date.now()
  const paused = change.action === 'pause' || (t.endsAt === null && change.action !== 'resume')
  // One that is up and is resumed starts over.
  const base = t.status === 'done' && change.addSec === undefined ? t.totalSec : t.leftSec
  const leftSec = Math.max(1, base + (change.addSec ?? 0))
  const total = Math.max(t.totalSec, leftSec) * 1000
  return act({
    op: 'time',
    at: now,
    total,
    ...(paused ? { left: leftSec * 1000 } : { endsAt: now + leftSec * 1000 }),
  })
}

export const cancelTimer = (remote: Remote, actor: Actor, id: string) =>
  ask(remote && (() => remote.act(actor.userId, { op: 'cancel', id: id.toUpperCase() })))
