import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native'
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { SearchStage, STAGE_SHIFT, type OpenStage, type StageSearch } from './SearchStage'
import { Text } from './Text'
import { useLayout } from './useLayout'
import { useKeyboardLift, useWindowFrame } from './WindowFrame'
import { PLAN } from '@/lib/strings'
import { colors, fonts, radius, space } from '@/theme/tokens'

type Reveal = (node: View | null) => void
const RevealCtx = createContext<Reveal>(() => {})
const StageCtx = createContext<OpenStage>(null)

/** Opens a recipe search over the whole sheet (phones). Null outside a phone sheet: search in place there. */
export function useSearchStage(): OpenStage {
  return useContext(StageCtx)
}

/** Closes the sheet the content sits in, with its exit; null outside a sheet. */
const DismissCtx = createContext<(() => void) | null>(null)
export function useSheetDismiss(): (() => void) | null {
  return useContext(DismissCtx)
}

/** Scrolls the sheet's body so `node` sits at the top: call it when a search field opens so the keyboard never hides it. */
export function useSheetReveal(): Reveal {
  return useContext(RevealCtx)
}

/**
 * A panel over a dimmed page: a bottom sheet on phones (slides up, grabber, half to most of the height), a centred
 * dialog when wide. The dimmed area is its own Pressable beside the panel, so no button sits inside another. A
 * `footer` (the save button) stays in view below the scrolling body.
 */
export function Sheet({
  title,
  subtitle,
  onClose,
  action,
  children,
  footer,
  fullScreen,
}: {
  title: string
  subtitle?: string
  onClose: () => void
  /** Replaces the close button (e.g. a "Done" link). */
  action?: React.ReactNode
  children: React.ReactNode
  footer?: React.ReactNode
  /** Phone: cover the whole screen (X at the top right) instead of rising as a sheet. */
  fullScreen?: boolean
}) {
  const { phone } = useLayout()
  const insets = useSafeAreaInsets()
  const win = useWindowDimensions()
  const kb = useKeyboardLift()
  const frame = useWindowFrame()
  // Android's nav bar lies over the bottom of the sheet, buttons and all.
  const navBar = Platform.OS === 'android' ? frame.insets.bottom : 0
  const sides =
    Platform.OS === 'android'
      ? { paddingLeft: frame.insets.left, paddingRight: frame.insets.right }
      : null
  const scroll = useRef<ScrollView>(null)
  const target = useRef<View | null>(null)
  // The keyboard lifts the whole panel and the panel shrinks to the room left above it, so the field and the
  // results under it stay in view. It runs on the UI thread, frame by frame with the keyboard.
  // A search over the sheet has the keyboard to itself: the panel stays still behind it until the keyboard is down again.
  const reduced = useReducedMotion()
  const [stage, setStage] = useState<{ search: StageSearch; fromY: number } | null>(null)
  const progress = useSharedValue(0)
  const still = useSharedValue(false)
  const closeStage = useRef<(() => void) | null>(null)
  const openStage = useCallback(
    (search: StageSearch) => {
      const node = search.anchor.current
      if (!node) return
      node.measureInWindow((_x, y) => {
        still.set(true)
        setStage((cur) => cur ?? { search, fromY: y })
      })
    },
    [still],
  )
  // Leaving: the modal is hidden while its contents are still here, so they slide away with it. The parent hears about
  // it once it is off screen (unmounting at once would empty the panel first, then slide the empty panel down).
  const [shown, setShown] = useState(true)
  const left = useRef(false)
  const finish = useRef(onClose)
  useEffect(() => {
    finish.current = onClose
  })
  const gone = useCallback(() => {
    if (left.current) return
    left.current = true
    finish.current()
  }, [])
  const dismiss = useCallback(() => {
    Keyboard.dismiss()
    setShown(false)
  }, [])
  useEffect(() => {
    if (shown) return
    // `onDismiss` is iOS only; this covers the rest, and an iOS that never sends it.
    const t = setTimeout(gone, Platform.OS === 'ios' ? 900 : 320)
    return () => clearTimeout(t)
  }, [shown, gone])
  const endStage = useCallback(() => setStage(null), [])
  useAnimatedReaction(
    () => progress.get() === 0 && kb.get() === 0,
    (idle, was) => {
      if (idle && was === false) still.set(false)
    },
  )
  const recede = useAnimatedStyle(() => {
    const p = progress.get()
    return {
      opacity: 1 - Math.min(1, p / 0.6),
      transform: [{ translateY: reduced ? 0 : -STAGE_SHIFT * p }],
    }
  })
  const lift = useAnimatedStyle(() => {
    const k = still.get() ? 0 : kb.get()
    const paddingBottom = Math.max(0, navBar - k)
    if (fullScreen) return { marginBottom: k, paddingBottom }
    const room = win.height - k - 56
    return {
      marginBottom: k,
      paddingBottom,
      maxHeight: Math.min(win.height * 0.88, room),
      minHeight: Math.min(win.height * 0.5, room),
    }
  })
  const reveal = useCallback<Reveal>((node) => {
    target.current = node
    if (!node) return
    setTimeout(() => {
      const inner = scroll.current?.getInnerViewNode?.()
      if (!inner || !node.measureLayout) return
      node.measureLayout(
        inner as never,
        (_x, y) => scroll.current?.scrollTo({ y: Math.max(0, y - 8), animated: true }),
        () => {},
      )
    }, 60)
  }, [])
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => reveal(target.current))
    return () => sub.remove()
  }, [reveal])
  const full = phone && !!fullScreen
  const Panel = phone ? Animated.View : View
  return (
    <DismissCtx.Provider value={dismiss}>
      <RevealCtx.Provider value={reveal}>
        <StageCtx.Provider value={phone ? openStage : null}>
          <Modal
            transparent
            visible={shown}
            onDismiss={gone}
            animationType={phone ? 'slide' : 'fade'}
            onRequestClose={() => (closeStage.current ? closeStage.current() : dismiss())}
            supportedOrientations={['portrait', 'landscape']}
          >
            <View
              style={[
                styles.root,
                phone ? [styles.rootPhone, sides] : styles.rootWide,
                !phone && { paddingBottom: space.lg + frame.keyboard },
              ]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={PLAN.close}
                onPress={dismiss}
                style={styles.backdrop}
              />
              <Panel
                style={[
                  styles.panel,
                  phone ? (full ? styles.panelFull : styles.panelPhone) : styles.panelWide,
                  full && { paddingTop: insets.top + 8 },
                  phone && lift,
                ]}
              >
                {phone && !full ? <View style={styles.grabber} /> : null}
                <Animated.View
                  style={[styles.inner, recede]}
                  pointerEvents={stage ? 'none' : 'auto'}
                >
                  <View style={styles.head}>
                    <View style={styles.headText}>
                      <Text accessibilityRole="header" style={styles.title}>
                        {title}
                      </Text>
                      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
                    </View>
                    {action ?? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={PLAN.close}
                        onPress={dismiss}
                        style={styles.x}
                      >
                        <Text style={{ fontSize: 16, color: colors.muted }}>{'✕'}</Text>
                      </Pressable>
                    )}
                  </View>
                  <ScrollView
                    ref={scroll}
                    keyboardShouldPersistTaps="handled"
                    style={styles.scroll}
                    contentContainerStyle={styles.body}
                  >
                    {children}
                  </ScrollView>
                  {footer ? <View style={styles.footer}>{footer}</View> : null}
                </Animated.View>
              </Panel>
              {stage ? (
                <SearchStage
                  search={stage.search}
                  fromY={stage.fromY}
                  progress={progress}
                  closeRef={closeStage}
                  onClosed={endStage}
                />
              ) : null}
            </View>
          </Modal>
        </StageCtx.Provider>
      </RevealCtx.Provider>
    </DismissCtx.Provider>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  rootPhone: { justifyContent: 'flex-end' },
  rootWide: { alignItems: 'center', justifyContent: 'center', padding: space.lg },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.scrim,
  },
  panel: { backgroundColor: colors.surface, gap: space.md, overflow: 'hidden' },
  panelPhone: {
    borderTopLeftRadius: radius.group,
    borderTopRightRadius: radius.group,
    paddingTop: 10,
  },
  panelFull: { flex: 1 },
  inner: { flexShrink: 1, gap: space.md },
  panelWide: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '88%',
    borderRadius: radius.group,
    paddingTop: space.lg,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 999,
    backgroundColor: colors.line,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
    paddingHorizontal: space.lg,
  },
  headText: { flex: 1, gap: 2 },
  title: { fontFamily: fonts.display, fontSize: 22, lineHeight: 27, color: colors.ink },
  subtitle: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  x: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.wash,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // The body shrinks to the panel's max height so it scrolls and the footer stays in view.
  scroll: { flexShrink: 1 },
  body: { gap: space.md, paddingHorizontal: space.lg, paddingBottom: 28 },
  footer: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: space.md,
    paddingHorizontal: space.lg,
    paddingBottom: space.lg,
    gap: space.sm,
  },
})
