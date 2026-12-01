import { useEffect, useMemo, useRef } from 'react'
import { Platform } from 'react-native'

import { useHouseholdInfo, usePrep, useToday, useWeek } from '@/lib/api/hooks'
import { minutesNowIn } from '@/lib/dates'

import devices from '../../../modules/tavshil-devices'

import { buildSnapshot, type WidgetSnapshot } from './model'

/**
 * Nudges the home-screen widget to refresh whenever what it shows (the plan and the prep schedule) changes while the
 * app is open. The widget itself fetches `/v1/up-next` on a schedule, so it stays right when the app is closed.
 * Also builds the snapshot the Apple Watch shows. Mount once, signed in.
 */
function useNativeWidgetSync(): WidgetSnapshot | null {
  const today = useToday()
  const timeZone = useHouseholdInfo().data?.location.timeZone
  const view = useWeek().data
  const prep = usePrep().data

  const snapshot = useMemo(() => {
    if (!today || !view) return null
    const now = Date.now()
    return buildSnapshot({
      today,
      now,
      nowMin: timeZone ? minutesNowIn(timeZone, new Date(now)) : null,
      view,
      prep,
    })
  }, [today, timeZone, view, prep])

  // Only touch the widget when what it shows actually differs from what was last pushed.
  const last = useRef<string | null>(null)
  useEffect(() => {
    if (!snapshot) return
    const { updatedAt: _t, ...shown } = snapshot
    const signature = JSON.stringify(shown)
    if (signature === last.current) return
    last.current = signature
    // The widget fetches its own data; this just makes it do so now rather than at its next scheduled refresh.
    devices.reloadPlanWidget()
  }, [snapshot])
  return snapshot
}

/** Returns the snapshot it pushes (the Apple Watch shows its `next` too), or null off iOS / before the plan loads. */
export const useWidgetSync: () => WidgetSnapshot | null =
  Platform.OS === 'ios' ? useNativeWidgetSync : () => null
