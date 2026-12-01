import { useCallback, useEffect, useState } from 'react'
import { AppState } from 'react-native'

import { packPicks, readPicks, sameIds } from '@/lib/mealScope'
import { storage } from '@/lib/storage'

/**
 * A list of ids remembered on this device for a few hours; none means everything. It outlives the
 * phone going in a pocket (the app goes to the background and comes back), not the next day's trip.
 * Coming back to the app re-reads it: a stale pick clears, a fresh one is kept alive.
 */
export function usePicks(key: string): [string[], (next: string[]) => void] {
  const [sel, setSel] = useState<string[]>(() => readPicks(storage.get(key), Date.now()))
  const set = useCallback(
    (next: string[]) => {
      setSel(next)
      storage.set(key, packPicks(next, Date.now()))
    },
    [key],
  )
  useEffect(() => {
    const keep = () => {
      const fresh = readPicks(storage.get(key), Date.now())
      setSel((cur) => (sameIds(cur, fresh) ? cur : fresh))
      storage.set(key, packPicks(fresh, Date.now()))
    }
    keep()
    const sub = AppState.addEventListener('change', (st) => st === 'active' && keep())
    return () => sub.remove()
  }, [key])
  return [sel, set]
}
