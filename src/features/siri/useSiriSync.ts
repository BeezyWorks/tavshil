import { useQueryClient } from '@tanstack/react-query'
import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect } from 'react'
import { AppState } from 'react-native'

import { reminders } from './reminders'
import { runSiriSync } from './run'
import { useSiriSettings } from './settings'

/**
 * Runs the Siri bridge on launch, whenever the app comes back to the front, and when the toggle is turned on.
 * Mount once, signed in. Nothing happens off iOS or with the toggle off.
 */
export function useSiriSync() {
  const qc = useQueryClient()
  const [{ enabled }] = useSiriSettings()
  useEffect(() => {
    if (!reminders.supported || !enabled) return
    void runSiriSync(qc)
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void runSiriSync(qc)
    })
    return () => sub.remove()
  }, [qc, enabled])
}

/** Also runs it when this screen gains focus (the shopping screen: Siri items appear as you look). */
export function useSiriSyncOnFocus() {
  const qc = useQueryClient()
  useFocusEffect(
    useCallback(() => {
      void runSiriSync(qc)
    }, [qc]),
  )
}
