import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Alert, Platform, StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  ZoomIn,
  type SharedValue,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { useMovePlanMeal, useRemovePlanMeal } from '@/lib/api/hooks'
import type { Id, ISODate, MealCard } from '@/lib/api/types'
import { colors } from '@/theme/tokens'

import { slotName } from './model'

/** A weeknight dinner that can be dragged to another night or removed. Holy-day meals have their own pages. */
export const isWeeknightDinner = (m: MealCard): boolean =>
  !!m.id && !m.virtual && m.slot === 'dinner' && !m.runKey && !m.holyDate

interface Rect {
  date: ISODate
  x: number
  y: number
  w: number
  h: number
}

/** A night that takes a dropped dinner, and the dinner already on it (they trade places). */
interface Zone {
  ref: React.RefObject<View | null>
  occupant: Id | null
}

interface Ctx {
  rects: SharedValue<Rect[]>
  /** The night under the finger ('' for none). */
  hover: SharedValue<string>
  /** True while a dinner is held; the pager stands still. */
  active: SharedValue<boolean>
  /** The day the held dinner came from, for lifting its rows above the others. */
  from: ISODate | null
  zones: React.MutableRefObject<Map<ISODate, Zone>>
  begin: (from: ISODate) => void
  measure: () => void
  end: () => void
  drop: (mealId: Id, to: ISODate, from: ISODate) => void
}

const DragCtx = createContext<Ctx | null>(null)
const useDrag = () => useContext(DragCtx)

/** Tight motion: short, one decisive ease-out, no overshoot. */
const SNAP = Easing.out(Easing.cubic)
const LIFT = { duration: 110, easing: SNAP }
const RETURN = { duration: 150, easing: SNAP }

/** A mouse drags at once (after a few pixels); a finger holds first, so scrolling still works. */
const FINE_POINTER =
  Platform.OS === 'web' &&
  typeof window !== 'undefined' &&
  !!window.matchMedia?.('(pointer: fine)').matches

/** A drag ends with a release over the meal, which must not count as a tap on it. */
const press = { held: false, until: 0 }
const markHeld = () => {
  press.held = true
}
const markReleased = () => {
  press.held = false
  press.until = Date.now() + 400
}
/** True while a dinner is held and for a moment after it lets go: taps in that window are the drag's own. */
export const dragSwallowsPress = () => press.held || Date.now() < press.until

/** Dinners that were just dropped, so their new place can pop them in. */
const justMoved = new Set<string>()

/** Wraps the week: knows where the nights are on screen and moves the dinner dropped on one. */
export function DragProvider({ children }: { children: React.ReactNode }) {
  const move = useMovePlanMeal()
  const rects = useSharedValue<Rect[]>([])
  const hover = useSharedValue('')
  const active = useSharedValue(false)
  const [from, setFrom] = useState<ISODate | null>(null)
  const zones = useRef(new Map<ISODate, Zone>())

  /** Where every enabled night is on screen right now. */
  const measure = useCallback(() => {
    const found: Rect[] = []
    const entries = [...zones.current.entries()]
    let pending = entries.length
    if (!pending) rects.value = []
    for (const [d, { ref }] of entries) {
      const node = ref.current
      if (!node) {
        if (--pending === 0) rects.value = found
        continue
      }
      node.measureInWindow((x, y, w, h) => {
        found.push({ date: d, x, y, w, h })
        if (--pending === 0) rects.value = found
      })
    }
  }, [rects])
  const begin = useCallback(
    (date: ISODate) => {
      setFrom(date)
      measure()
    },
    [measure],
  )
  const end = useCallback(() => setFrom(null), [])
  const drop = useCallback(
    (mealId: Id, to: ISODate, from: ISODate) => {
      const swapId = zones.current.get(to)?.occupant ?? undefined
      justMoved.add(mealId)
      if (swapId) justMoved.add(swapId)
      setTimeout(() => {
        justMoved.delete(mealId)
        if (swapId) justMoved.delete(swapId)
      }, 1500)
      move.mutate({ mealId, to, from, swapId })
    },
    [move],
  )
  const value = useMemo<Ctx>(
    () => ({ rects, hover, active, from, zones, begin, measure, end, drop }),
    [rects, hover, active, from, begin, measure, end, drop],
  )
  return <DragCtx.Provider value={value}>{children}</DragCtx.Provider>
}

/** Is a dinner being dragged out of this day? (Its rows and group sit above the others while it travels.) */
export function useLifted(date: ISODate | ISODate[]): boolean {
  const c = useDrag()
  if (!c?.from) return false
  return Array.isArray(date) ? date.includes(c.from) : date === c.from
}

/** True while a dinner is held; the week pager stands still. */
export const useDragActive = (): SharedValue<boolean> | undefined => useDrag()?.active

/** Is this meal one the week lets you drag or remove? (Not in the month, not holy-day meals.) */
export function useCanEdit(meal: MealCard): boolean {
  return !!useDrag() && isWeeknightDinner(meal)
}

/** Lets a drag clip nothing while it travels. */
export function useDragging(): boolean {
  return !!useDrag()?.from
}

/**
 * Makes a night a place a dinner can be dropped. Put `ref` on the day's view and render `overlay` inside it:
 * the night lights up while a dinner is over it.
 */
export function useDropZone(date: ISODate, enabled: boolean, occupant: Id | null = null) {
  const c = useDrag()
  const ref = useRef<View>(null)
  const zones = c?.zones
  const measure = c?.measure
  useEffect(() => {
    if (!zones || !measure || !enabled) return
    zones.current.set(date, { ref, occupant })
    // Measure once the layout has settled, so a quick drag finds the nights already placed.
    const t = setTimeout(measure, 150)
    return () => {
      clearTimeout(t)
      if (zones.current.get(date)?.ref === ref) zones.current.delete(date)
    }
  }, [zones, date, enabled, occupant, measure])
  const hover = c?.hover
  const style = useAnimatedStyle(() => ({
    opacity: withTiming(hover && hover.value === date ? 1 : 0, { duration: 140 }),
  }))
  const overlay = c ? <Animated.View pointerEvents="none" style={[styles.zone, style]} /> : null
  return { ref, overlay }
}

/** Which night is under the point, if any. */
function hit(rects: Rect[], x: number, y: number): string {
  'worklet'
  for (const r of rects) if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return r.date
  return ''
}

/** Press and hold a weeknight dinner, then drag it to another night. Other meals pass through untouched. */
export function DragMeal({ meal, children }: { meal: MealCard; children: React.ReactNode }) {
  const c = useDrag()
  const on = !!c && isWeeknightDinner(meal)
  const tx = useSharedValue(0)
  const ty = useSharedValue(0)
  const lift = useSharedValue(0)
  const gone = useSharedValue(0)
  const started = useSharedValue(false)
  // Dummy values keep the hooks unconditional where there is no drag context (a hosted page).
  const fallback = useSharedValue(false)
  const fallbackHover = useSharedValue('')
  const fallbackRects = useSharedValue<Rect[]>([])
  const active = c?.active ?? fallback
  const hover = c?.hover ?? fallbackHover
  const rects = c?.rects ?? fallbackRects
  const begin = c?.begin
  const end = c?.end
  const drop = c?.drop
  const date = meal.date
  const id = meal.id as Id

  const pan = Gesture.Pan()
    .enabled(on)
    .minDistance(FINE_POINTER ? 6 : 10)
    .activateAfterLongPress(FINE_POINTER ? 0 : 220)
    .onStart(() => {
      active.value = true
      started.value = true
      scheduleOnRN(markHeld)
      lift.value = withTiming(1, LIFT)
      if (begin) scheduleOnRN(begin, date)
    })
    .onUpdate((e) => {
      tx.value = e.translationX
      ty.value = e.translationY
      const over = hit(rects.value, e.absoluteX, e.absoluteY)
      hover.value = over === date ? '' : over
    })
    .onEnd(() => {
      const to = hover.value
      if (to && drop) {
        gone.value = withTiming(1, { duration: 120 })
        scheduleOnRN(drop, id, to as ISODate, date)
      }
    })
    .onFinalize(() => {
      active.value = false
      if (started.value) {
        started.value = false
        scheduleOnRN(markReleased)
      }
      hover.value = ''
      lift.value = withTiming(0, LIFT)
      if (gone.value === 0) {
        tx.value = withTiming(0, RETURN)
        ty.value = withTiming(0, RETURN)
      }
      if (end) scheduleOnRN(end)
    })

  const style = useAnimatedStyle(() => ({
    opacity: 1 - gone.value,
    zIndex: lift.value > 0.01 || gone.value > 0 ? 100 : 0,
    transform: [
      { translateX: tx.value },
      { translateY: ty.value },
      { scale: 1 + 0.04 * lift.value },
    ],
    shadowOpacity: 0.22 * lift.value,
    shadowRadius: 14 * lift.value,
    elevation: 8 * lift.value,
  }))

  if (!on) return <>{children}</>
  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        entering={justMoved.has(id) ? ZoomIn.duration(150).easing(SNAP) : undefined}
        style={[styles.card, style]}
      >
        {children}
      </Animated.View>
    </GestureDetector>
  )
}

/** Asks first, then removes a weeknight dinner. */
export function useConfirmRemove() {
  const remove = useRemovePlanMeal()
  return (meal: MealCard) => {
    const name = slotName(meal).toLowerCase()
    const msg = `Remove this ${name} from the plan?`
    const run = () => remove.mutate(meal.id as Id)
    if (Platform.OS === 'web') {
      if (window.confirm(msg)) run()
    } else {
      Alert.alert(`Remove ${name}?`, msg, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: run },
      ])
    }
  }
}

const styles = StyleSheet.create({
  zone: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.accentSoft,
    borderWidth: 2,
    borderColor: colors.accent,
    borderRadius: 10,
  },
  card: { shadowColor: '#000', shadowOffset: { width: 0, height: 6 } },
})
