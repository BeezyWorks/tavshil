/**
 * Live updates: a WebSocket that says what kind of thing changed in the household (on another phone, or through the
 * AI), so open screens refetch it straight away. It carries no data. While the app is in the background the socket
 * is closed; on the way back everything on screen is refreshed once.
 */
import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { useEffect } from 'react'
import { AppState, Platform } from 'react-native'

import { tokenStore } from '@/features/account/tokens'
import { API_URL, USE_MOCK } from '@/lib/config'

import { CLIENT_ID } from './clientId'
import { flushTicks } from './useTicks'

/** The server's topics (`worker/live.ts`) as query groups. */
const TOPIC_KEYS: Record<string, string[]> = {
  plan: [
    'plan',
    'hosted',
    'hostedMeal',
    'mealRecipes',
    'meal',
    'calendar',
    'upcoming',
    'suggestions',
  ],
  shopping: ['shopping', 'sections'],
  prep: ['prep'],
  recipes: ['recipes', 'recipe', 'version', 'tags', 'collections'],
  people: ['household', 'contacts', 'person'],
  household: ['info', 'prefs'],
  pantry: ['pantry'],
  kitchen: ['kitchen'],
  sharing: ['shares'],
}

/** Changes often come in a burst (the AI planning a week): wait this long for the rest, then refetch once. */
const GATHER_MS = 250
const PING_MS = 30_000
const PONG_MS = 10_000
const BACKOFF_MS = [1000, 2000, 5000, 15_000, 30_000]

const base64Url = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

function liveUrl(): string {
  const origin = API_URL || (Platform.OS === 'web' ? window.location.origin : '')
  return `${origin.replace(/^http/, 'ws')}/api/live?client=${CLIENT_ID}`
}

/** Refetches what the topics cover, but not over a change of this app's own that is still being saved. */
function refresher(qc: QueryClient) {
  const topics = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const run = () => {
    if (qc.isMutating()) {
      timer = setTimeout(run, GATHER_MS)
      return
    }
    timer = undefined
    const keys = new Set([...topics].flatMap((t) => TOPIC_KEYS[t] ?? []))
    topics.clear()
    void qc.invalidateQueries({ predicate: (q) => keys.has(String((q.queryKey as QueryKey)[0])) })
  }
  return {
    add(more: string[]) {
      more.forEach((t) => topics.add(t))
      timer ??= setTimeout(run, GATHER_MS)
    },
    stop: () => clearTimeout(timer),
  }
}

function connect(qc: QueryClient): () => void {
  const refresh = refresher(qc)
  let ws: WebSocket | null = null
  let retry: ReturnType<typeof setTimeout> | undefined
  let ping: ReturnType<typeof setInterval> | undefined
  let pong: ReturnType<typeof setTimeout> | undefined
  let fails = 0
  let missed = false
  let stopped = false

  const quiet = () => {
    clearInterval(ping)
    clearTimeout(pong)
  }
  const drop = () => {
    quiet()
    const old = ws
    ws = null
    if (old) {
      old.onopen = old.onmessage = old.onclose = old.onerror = null
      old.close()
    }
  }
  const again = () => {
    drop()
    if (stopped) return
    missed = true
    clearTimeout(retry)
    const ms = BACKOFF_MS[Math.min(fails++, BACKOFF_MS.length - 1)]
    // Spread out, so a server restart is not met by every phone at once.
    retry = setTimeout(open, ms * (0.75 + Math.random() * 0.5))
  }
  const open = () => {
    const token = tokenStore.get()
    if (stopped || !token) return
    try {
      ws = new WebSocket(liveUrl(), ['tavshil.live', `token.${base64Url(token)}`])
    } catch {
      return again()
    }
    ws.onopen = () => {
      fails = 0
      // Whatever happened while there was no connection.
      if (missed) refresh.add(Object.keys(TOPIC_KEYS))
      missed = false
      void flushTicks()
      ping = setInterval(() => {
        ws?.send('ping')
        clearTimeout(pong)
        pong = setTimeout(again, PONG_MS)
      }, PING_MS)
    }
    ws.onmessage = (e) => {
      if (e.data === 'pong') return clearTimeout(pong)
      try {
        refresh.add((JSON.parse(String(e.data)) as { topics: string[] }).topics)
      } catch {
        // Not for us.
      }
    }
    ws.onclose = again
    ws.onerror = again
  }
  open()
  return () => {
    stopped = true
    clearTimeout(retry)
    refresh.stop()
    drop()
  }
}

/** Connected while someone is signed in and the app is in front. Mount once. */
export function useLive(qc: QueryClient, signedIn: boolean) {
  useEffect(() => {
    if (!signedIn || USE_MOCK) return
    let close: (() => void) | null = null
    let away = false
    const front = (on: boolean) => {
      if (!on) {
        close?.()
        close = null
        away = true
        return
      }
      if (close) return
      if (away) void qc.invalidateQueries()
      away = false
      close = connect(qc)
    }
    if (Platform.OS === 'web') {
      const sync = () => front(document.visibilityState === 'visible')
      sync()
      document.addEventListener('visibilitychange', sync)
      return () => {
        document.removeEventListener('visibilitychange', sync)
        close?.()
      }
    }
    front(AppState.currentState !== 'background')
    // `inactive` is a glance at Control Centre or the app switcher, not leaving.
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'inactive') front(s === 'active')
    })
    return () => {
      sub.remove()
      close?.()
    }
  }, [qc, signedIn])
}
