import { DurableObject } from 'cloudflare:workers'

import { currentUser } from './auth'
import type { Env } from './env'
import { ApiError } from './http'
import { openDb } from './services/ctx'
import { ensureActor } from './services/households'

// ---------------------------------------------------------------------------------------------------------------
// Live updates. Each household has one `HouseholdLive` object that holds a WebSocket per open app. After any write
// (web, REST key or MCP) the Worker tells it what kind of thing changed, and it passes that on; the app refetches
// those queries. Only topic names travel, never data, so what a person may read is still decided by the API.

/** What changed, as the app groups its queries (`src/lib/api/live.ts`). */
export type Topic =
  | 'plan'
  | 'shopping'
  | 'prep'
  | 'recipes'
  | 'people'
  | 'household'
  | 'pantry'
  | 'kitchen'
  | 'sharing'

export const PROTOCOL = 'tavshil.live'
/** Close code for "you are no longer in this household": the app reconnects, to the one it is in now. */
const MOVED = 4001

const SHOP_AND_PREP: Topic[] = ['plan', 'shopping', 'prep', 'pantry']

/** REST operations by their tag. Tags left out change nothing another screen shows. */
const TAG_TOPICS: Record<string, Topic[]> = {
  Household: ['household', 'people', ...SHOP_AND_PREP],
  People: ['people', 'plan', 'recipes'],
  Recipes: ['recipes', ...SHOP_AND_PREP],
  Catalog: ['recipes', 'shopping'],
  Planning: SHOP_AND_PREP,
  Shopping: ['shopping'],
  Kitchen: ['kitchen', 'pantry', 'shopping'],
  Sharing: ['sharing', 'recipes'],
  'Public recipes': ['recipes'],
}
const ONLY_PREP = new Set(['setPrepDone', 'mark_prep_done'])

/** MCP tools that change something, by what their name is about. */
const TOOL_TOPICS: [RegExp, Topic[]][] = [
  [/timer/, []],
  [/shopping|section/, ['shopping']],
  [/meal|menu/, SHOP_AND_PREP],
  [/use_soon/, ['pantry', 'shopping']],
  [/equipment/, ['kitchen']],
  [/household|preferences/, TAG_TOPICS.Household],
  [/person|contact|constraints|note|reaction/, TAG_TOPICS.People],
  [/ingredient/, TAG_TOPICS.Catalog],
  [/recipe|variation|dimension/, TAG_TOPICS.Recipes],
  [/share|link/, TAG_TOPICS.Sharing],
]

export const topicsOfOperation = (op: { id: string; tag: string }): Topic[] =>
  ONLY_PREP.has(op.id) ? ['prep'] : (TAG_TOPICS[op.tag] ?? [])

export const topicsOfTool = (name: string): Topic[] =>
  ONLY_PREP.has(name) ? ['prep'] : (TOOL_TOPICS.find(([re]) => re.test(name))?.[1] ?? [])

/** `client` names the app that made a change, so it is not told about it: it already shows the result. */
interface Seat {
  userId: string
  client: string
}

export class HouseholdLive extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // Answered without waking the object, so an idle app costs nothing.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({
      userId: url.searchParams.get('user') ?? '',
      client: url.searchParams.get('client') ?? '',
    } satisfies Seat)
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { 'sec-websocket-protocol': PROTOCOL },
    })
  }

  publish(topics: Topic[], from: string | null) {
    const message = JSON.stringify({ topics })
    for (const ws of this.ctx.getWebSockets()) {
      const seat = ws.deserializeAttachment() as Seat | null
      if (from && seat?.client === from) continue
      try {
        ws.send(message)
      } catch {
        // Already gone; its app refetches when it reconnects.
      }
    }
  }

  /** Someone left (or was removed): their apps reconnect, and land in the household they are in now. */
  drop(userId: string) {
    for (const ws of this.ctx.getWebSockets())
      if ((ws.deserializeAttachment() as Seat | null)?.userId === userId) ws.close(MOVED, 'moved')
  }

  webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code)
    } catch {
      // Closed already.
    }
  }
}

const seatOf = (env: Env, householdId: string) =>
  env.LIVE ? env.LIVE.get(env.LIVE.idFromName(householdId)) : null

/** Tells the household's open apps what changed. Never fails the write that caused it. */
export async function publishLive(
  env: Env,
  householdId: string,
  topics: Topic[],
  from: string | null = null,
): Promise<void> {
  if (!topics.length || !householdId) return
  try {
    await seatOf(env, householdId)?.publish(topics, from)
  } catch (e) {
    console.error('[live] publish failed', e instanceof Error ? e.message : e)
  }
}

export async function dropLive(env: Env, householdId: string, userId: string): Promise<void> {
  try {
    await seatOf(env, householdId)?.drop(userId)
  } catch (e) {
    console.error('[live] drop failed', e instanceof Error ? e.message : e)
  }
}

const fromBase64Url = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'))

/**
 * `GET /api/live`. A browser cannot set headers on a WebSocket, so the session token comes as a second subprotocol
 * (`token.<base64url>`), which, unlike a query string, is not written to logs.
 */
export async function openLive(request: Request, env: Env): Promise<Response> {
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket')
    throw new ApiError(426, 'upgrade_required', 'This address is for live updates only')
  if (!env.LIVE) throw new ApiError(503, 'unavailable', 'Live updates are not available')
  const token = (request.headers.get('sec-websocket-protocol') ?? '')
    .split(',')
    .map((p) => p.trim())
    .find((p) => p.startsWith('token.'))
    ?.slice('token.'.length)
  let authorization = ''
  try {
    authorization = token ? `Bearer ${fromBase64Url(token)}` : ''
  } catch {
    // Not base64: no token.
  }
  const user = authorization
    ? await currentUser(new Request(request.url, { headers: { authorization } }), env)
    : null
  if (!user) throw new ApiError(401, 'unauthorized', 'sign in required')
  const actor = await ensureActor(openDb(env.DB), user, 'web')
  const url = new URL('https://live.internal/')
  url.searchParams.set('user', user.id)
  url.searchParams.set(
    'client',
    (new URL(request.url).searchParams.get('client') ?? '').slice(0, 64),
  )
  return seatOf(env, actor.householdId)!.fetch(
    new Request(url, { headers: { upgrade: 'websocket' } }),
  )
}
