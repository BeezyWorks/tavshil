/**
 * Offline reads. The query cache is saved to the device and restored on launch, so every screen the
 * user has opened (and everything warmed up below) renders from disk with no loading state, with or
 * without a connection. A refetch in the background replaces it when the network is there.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'
import { QueryClient, focusManager, type Query } from '@tanstack/react-query'
import type { PersistQueryClientProviderProps } from '@tanstack/react-query-persist-client'
import { useEffect } from 'react'
import { AppState, Platform } from 'react-native'

import { api } from './client'
import { staleRecipes } from './staleRecipes'
import type { RecipeSummary } from './types'

const WEEK = 7 * 24 * 60 * 60 * 1000

/** Bump when the shape of cached data changes, so old caches are dropped instead of misread. */
const CACHE_VERSION = '3'

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000,
        // Must be at least the persister's maxAge, or restored data is collected straight away.
        gcTime: WEEK,
        retry: 1,
        // Run the fetch even when the device says it is offline; a failure keeps the cached data.
        networkMode: 'offlineFirst',
      },
    },
  })
}

/** Not worth keeping on disk: throwaway searches and the API key list. */
const SKIP = new Set(['mealRecipes', 'suggestions', 'keys'])

export const persistOptions: PersistQueryClientProviderProps['persistOptions'] = {
  persister: createAsyncStoragePersister({
    storage: AsyncStorage,
    key: 'tavshil-query-cache',
    // Writing out the whole cache takes a moment on a phone. Ticks are saved on their own (`useTicks.ts`).
    throttleTime: 3000,
  }),
  maxAge: WEEK,
  buster: CACHE_VERSION,
  dehydrateOptions: {
    shouldDehydrateQuery: (q: Query) =>
      q.state.status === 'success' && !SKIP.has(String(q.queryKey[0])),
  },
}

async function inBatches<T>(items: T[], size: number, fn: (item: T) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += size) {
    await Promise.allSettled(items.slice(i, i + size).map(fn))
  }
}

/** Resolves once the screen on show has its data, so warming up never competes with it. */
async function screenSettled(qc: QueryClient, maxMs = 8000) {
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
  // Long enough for the first screen to mount and ask.
  await pause(1200)
  for (let waited = 0; waited < maxMs && qc.isFetching(); waited += 250) await pause(250)
}

/** When each saved recipe had last changed, as of the copy on this device: `{ [recipeId]: changedAt }`. */
const STAMPS = ['recipeStamps']

/**
 * Fetches what the user will want with no signal (menu, shopping, prep, people, and every recipe for cooking mode)
 * once signed in, so offline does not depend on having opened each screen first. It waits for the screen on show,
 * goes a few at a time, and fetches only the recipes that changed since they were last saved here.
 */
export async function warmOfflineCache(qc: QueryClient) {
  await screenSettled(qc)
  const get = (queryKey: unknown[], queryFn: () => Promise<unknown>) => () =>
    qc.prefetchQuery({ queryKey, queryFn })
  await inBatches(
    [
      get(['shopping'], () => api.getShoppingList()),
      get(['prep'], () => api.getPrepSchedule()),
      get(['plan', 'week', 'today'], () => api.getWeek(undefined)),
      get(['recipes', '', {}], () => api.searchRecipes('', {})),
      get(['info'], () => api.getHouseholdInfo()),
      get(['prefs'], () => api.getPrefs()),
      get(['household'], () => api.getHousehold()),
      get(['contacts'], () => api.getContacts()),
      get(['sections'], () => api.getSections()),
      get(['collections'], () => api.getCollections()),
      get(['pantry'], () => api.getPantry()),
      get(['kitchen'], () => api.getKitchen()),
    ],
    3,
    (fetch) => fetch(),
  )
  const list = qc.getQueryData<RecipeSummary[]>(['recipes', '', {}])
  if (!list) return
  const stamps = qc.getQueryData<Record<string, number>>(STAMPS) ?? {}
  const old = staleRecipes(list, stamps, (id) => !!qc.getQueryData(['recipe', id]))
  await inBatches(old, 3, async (r) => {
    const recipe = await api.getRecipe(r.id)
    qc.setQueryData(['recipe', r.id], recipe)
    // Cooking mode opens one version at a time; it is the same data.
    for (const version of recipe.versions)
      qc.setQueryData(['version', version.id], { recipe, version })
    if (r.changedAt)
      qc.setQueryData<Record<string, number>>(STAMPS, (s) => ({ ...s, [r.id]: r.changedAt! }))
  })
}

/** Warms the cache once per signed-in session. */
export function useOfflineWarmup(qc: QueryClient, signedIn: boolean) {
  useEffect(() => {
    if (signedIn) void warmOfflineCache(qc)
  }, [qc, signedIn])
}

/**
 * Coming back from the background refetches whatever went stale while away. React Query only knows
 * about tab visibility on the web; on a phone it needs `AppState`. Without this, reopening the app the
 * next day shows yesterday's `today` and plan until something else triggers a fetch.
 */
export function useRefetchOnForeground() {
  useEffect(() => {
    if (Platform.OS === 'web') return
    const sub = AppState.addEventListener('change', (state) => {
      focusManager.setFocused(state === 'active')
    })
    return () => sub.remove()
  }, [])
}
