import React, { useCallback, useEffect, useRef } from 'react'
import { Keyboard, Platform, StyleSheet, View } from 'react-native'
import Animated, {
  Easing,
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'

import type { Id, MealRecipeHit } from '@/lib/api/types'
import { colors, space } from '@/theme/tokens'

import { RecipePicker } from './RecipePicker'
import { useWindowFrame } from './WindowFrame'

/** The iOS sheet curve: the bar travels with the keyboard and lands with it. */
const CURVE = Easing.bezier(0.32, 0.72, 0, 1)
const OPEN_MS = 380
const CLOSE_MS = 280
/** How far the sheet's own content drifts up as it leaves. */
export const STAGE_SHIFT = 20

/** What a search opened over a sheet needs. */
export interface StageSearch {
  /** The tile or field the search bar rises from and returns to. */
  anchor: React.RefObject<View | null>
  mealId?: Id
  placeholder: string
  onPick: (hit: MealRecipeHit) => void
  onAddWithoutRecipe: (text: string) => void
}

/** Opens a search over the sheet; null where there is none (the wide panel), so callers search in place. */
export type OpenStage = ((search: StageSearch) => void) | null

/**
 * A search over a whole sheet. The bar slides from `fromY` (where it was tapped) to the top while the sheet behind it
 * fades away; closing or picking plays it backwards. It lies over the sheet rather than inside its scrolling body, so
 * nothing is laid out again while it moves and neither the keyboard nor the scroll position can push it around.
 */
export function SearchStage({
  search,
  fromY,
  progress,
  closeRef,
  onClosed,
}: {
  search: StageSearch
  fromY: number
  /** 0 is the sheet, 1 is the search. The sheet reads it to fade its own content. */
  progress: SharedValue<number>
  /** Filled in with the way to close it (the hardware back button uses it). */
  closeRef: React.MutableRefObject<(() => void) | null>
  onClosed: () => void
}) {
  const insets = useSafeAreaInsets()
  const frame = useWindowFrame()
  // Android: the results end above the keyboard, or the nav bar. iOS insets the list itself.
  const bottom = Platform.OS === 'android' ? frame.keyboard || frame.insets.bottom : 0
  const side = Platform.OS === 'android' ? frame.insets : { left: 0, right: 0 }
  const reduced = useReducedMotion()
  const top = insets.top + space.sm
  /** Where the bar starts and ends (window y); re-measured on the way back. */
  const home = useSharedValue(fromY)
  const closing = useRef(false)

  useEffect(() => {
    let started = false
    const start = () => {
      if (started || closing.current) return
      started = true
      // Reduced motion keeps the fade and drops the travel (see the styles).
      progress.set(
        withTiming(1, { duration: OPEN_MS, easing: CURVE, reduceMotion: ReduceMotion.Never }),
      )
    }
    // Raising the keyboard holds the UI thread for a few frames, which would swallow the start of the slide. So it
    // waits for the keyboard to set off and they rise together; with none (hardware keyboard, web) it just goes.
    const sub = Keyboard.addListener('keyboardWillShow', start)
    const timer = setTimeout(start, Platform.OS === 'ios' ? 160 : 0)
    return () => {
      sub.remove()
      clearTimeout(timer)
    }
  }, [progress])

  const close = useCallback(
    (then?: () => void) => {
      if (closing.current) return
      closing.current = true
      Keyboard.dismiss()
      // First, so a dish just picked is already in the list and the bar returns to where the tile is now.
      then?.()
      const run = (y?: number) => {
        if (y !== undefined) home.set(y)
        progress.set(
          withTiming(
            0,
            { duration: CLOSE_MS, easing: CURVE, reduceMotion: ReduceMotion.Never },
            (done) => {
              'worklet'
              if (done) scheduleOnRN(onClosed)
            },
          ),
        )
      }
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const node = search.anchor.current
          if (!node) return run()
          node.measureInWindow((_x, y, _w, h) =>
            run(h ? y + (reduced ? 0 : STAGE_SHIFT) : undefined),
          )
        }),
      )
    },
    [home, onClosed, progress, reduced, search.anchor],
  )
  useEffect(() => {
    closeRef.current = close
    return () => {
      closeRef.current = null
    }
  }, [close, closeRef])

  const ground = useAnimatedStyle(() => ({
    opacity: interpolate(progress.get(), [0, 0.6], [0, 1], 'clamp'),
  }))
  const bar = useAnimatedStyle(() => {
    const p = progress.get()
    return {
      opacity: interpolate(p, [0, 0.25], [0, 1], 'clamp'),
      transform: [{ translateY: reduced ? 0 : (home.get() - top) * (1 - p) }],
    }
  })
  const list = useAnimatedStyle(() => {
    const p = progress.get()
    return {
      opacity: interpolate(p, [0.75, 1], [0, 1], 'clamp'),
      transform: [{ translateY: reduced ? 0 : 24 * (1 - p) }],
    }
  })

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, styles.ground, ground]} />
      <View
        style={[
          styles.body,
          {
            paddingTop: top,
            paddingBottom: bottom,
            paddingLeft: space.lg + side.left,
            paddingRight: space.lg + side.right,
          },
        ]}
      >
        <RecipePicker
          fill
          boxStyle={bar}
          listStyle={list}
          mealId={search.mealId}
          placeholder={search.placeholder}
          showListWhenEmpty={false}
          onPick={(hit) => close(() => search.onPick(hit))}
          onAddWithoutRecipe={(t) => close(() => search.onAddWithoutRecipe(t))}
          onClose={() => close()}
        />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  ground: { backgroundColor: colors.surface },
  body: { flex: 1 },
})
