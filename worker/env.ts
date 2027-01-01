import type { HouseholdLive } from './live'
import type { TimersBinding } from './services/timers'

export interface Env {
  DB: D1Database
  /** One object per household, holding its open apps' live connections (`live.ts`). */
  LIVE?: DurableObjectNamespace<HouseholdLive>
  /** "1" while the database is being moved: everything can be read and nothing changed (writes answer 503). */
  READ_ONLY?: string
  /** Static assets (the exported Expo web app). */
  ASSETS: Fetcher
  /** Service binding to the accounts Worker (auth.baderech.app). Absent in plain local dev. */
  AUTH?: Fetcher
  /** Service binding to Sync Timers (`TavshilTimers` in the Timers Worker). Absent in tests that don't need it. */
  TIMERS?: TimersBinding
  /** Accounts origin, used when there is no service binding. */
  AUTH_URL: string
  /** This site's origin, for the MCP resource URL and links. */
  PUBLIC_URL: string
  /** Local dev only (`.dev.vars`): "1" accepts `Bearer dev-<name>` as user `dev-<name>`
   * and allows the Expo dev server's origin. Never set in production. */
  DEV_AUTH?: string
  /** Shared secret (`wrangler secret put ACCOUNT_EVENTS_SECRET`) the accounts Worker sends with account-deleted
   * notices. Unset: the notice endpoint refuses everything. */
  ACCOUNT_EVENTS_SECRET?: string
  /** Per-IP limit on bad API keys and tokens. Absent in plain local dev. */
  AUTH_LIMIT?: RateLimit
}
