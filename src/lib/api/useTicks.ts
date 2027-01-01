import AsyncStorage from '@react-native-async-storage/async-storage'
import type { QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { AppState, Platform } from 'react-native'

import { ApiError } from './http'
import { createTicks, type Tick } from './ticks'
import type { ShoppingLine } from './types'

/** One per account, so nobody sends someone else's. */
let owner = ''
const fileOf = () => `tavshil.shopping.ticks.${owner}`

let client: QueryClient | null = null
let send: (ticks: Tick[]) => Promise<unknown> = async () => {}

/**
 * Worth sending again: no connection, a busy or restarting server, or a session that has just ended (signing back in
 * sends it). Anything else the server says about a tick is its last word.
 */
const isFinal = (e: unknown) =>
  e instanceof ApiError && e.status >= 400 && e.status < 500 && ![401, 408, 429].includes(e.status)

const ticks = createTicks({
  send: (t) => send(t),
  load: () => AsyncStorage.getItem(fileOf()),
  save: (text) => (text ? AsyncStorage.setItem(fileOf(), text) : AsyncStorage.removeItem(fileOf())),
  isFinal,
  // Touches the cached list so what mirrors it (the widget, the Watch) reloads now that the server has the tick.
  onSent: () => client?.setQueryData<ShoppingLine[]>(['shopping'], (old) => (old ? [...old] : old)),
  onDropped: () => void client?.invalidateQueries({ queryKey: ['shopping'] }),
})

export const flushTicks = ticks.flush
/** The list as it will be once this device's ticks have landed (see `ticks.ts`). */
export const withTicks = ticks.over

/** Ticks a line, or unticks it: on every cached view of the list now, on the server as soon as it can be reached. */
export function tickLine(qc: QueryClient, key: string, checked: boolean) {
  ticks.add(key, checked)
  qc.setQueriesData<ShoppingLine[]>({ queryKey: ['shopping'] }, (old) =>
    old?.map((l) => (l.id === key ? { ...l, checked } : l)),
  )
}

/** Sends ticks left from last time, and any that could not be sent when the connection comes back. Mount once. */
export function useTicks(
  qc: QueryClient,
  userId: string | null,
  sender: (ticks: Tick[]) => Promise<unknown>,
) {
  useEffect(() => {
    client = qc
    send = sender
  }, [qc, sender])
  useEffect(() => {
    if (!userId) return
    owner = userId
    void ticks.restore()
    if (Platform.OS === 'web') {
      const go = () => void ticks.flush()
      window.addEventListener('online', go)
      return () => {
        window.removeEventListener('online', go)
        ticks.reset()
      }
    }
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void ticks.flush()
    })
    return () => {
      sub.remove()
      ticks.reset()
    }
  }, [userId])
}
