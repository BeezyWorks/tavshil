import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { Keyboard, Platform, StyleSheet, View } from 'react-native'
import {
  useAnimatedKeyboard,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated'
import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context'

import { colors } from '@/theme/tokens'

const ANDROID = Platform.OS === 'android'
const NO_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 }

interface WindowFrameValue {
  /** The system bars. A Modal is a window of its own: use these there, not the insets the nav frame has used up. */
  insets: EdgeInsets
  /** Android: how much of the window's bottom the open keyboard covers, nav bar included. 0 elsewhere. */
  keyboard: number
}
const FrameCtx = createContext<WindowFrameValue>({ insets: NO_INSETS, keyboard: 0 })
export const useWindowFrame = () => useContext(FrameCtx)

/**
 * Wraps the whole app. Android draws edge to edge and no longer resizes the window for the keyboard, so this does: the
 * page ends where the keyboard starts, and Android's scroll views then bring the focused field into view themselves.
 * It also keeps pages off a nav bar at the side (landscape).
 * iOS and the web handle the keyboard per screen, so there it only passes the insets on.
 */
export function WindowFrame({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets()
  const [height, setHeight] = useState(0)
  useEffect(() => {
    if (!ANDROID) return
    const show = Keyboard.addListener('keyboardDidShow', (e) => setHeight(e.endCoordinates.height))
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  // React Native reports the height above the nav bar; the page reaches under it.
  const keyboard = height > 0 ? height + insets.bottom : 0
  const value = useMemo(() => ({ insets, keyboard }), [insets, keyboard])
  return (
    <FrameCtx.Provider value={value}>
      {ANDROID ? (
        // Turned sideways, the three-button nav bar sits at the side.
        <View
          style={[
            styles.frame,
            { paddingBottom: keyboard, paddingLeft: insets.left, paddingRight: insets.right },
          ]}
        >
          {children}
        </View>
      ) : (
        children
      )}
    </FrameCtx.Provider>
  )
}

/** Android: a strip behind the clock and status icons, so a page scrolled under them does not show through. */
export function StatusBarCover() {
  const { insets } = useWindowFrame()
  if (!ANDROID) return null
  return <View pointerEvents="none" style={[styles.cover, { height: insets.top }]} />
}

function useAndroidKeyboardLift(): SharedValue<number> {
  const { keyboard } = useWindowFrame()
  const lift = useSharedValue(keyboard)
  useEffect(() => {
    lift.set(withTiming(keyboard, { duration: 220 }))
  }, [keyboard, lift])
  return lift
}

/**
 * How far a bottom panel in a Modal must rise to clear the keyboard, animated. Android does not use Reanimated's
 * keyboard hook: it only watches the main window, not a Modal's, and it turns edge to edge off when it unmounts.
 */
export const useKeyboardLift: () => SharedValue<number> = ANDROID
  ? useAndroidKeyboardLift
  : () => useAnimatedKeyboard().height

const styles = StyleSheet.create({
  frame: { flex: 1, backgroundColor: colors.ground },
  cover: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: colors.ground },
})
