import { useRouter, type Href } from 'expo-router'
import React, { createContext, useContext, useEffect, useRef, useState } from 'react'
import {
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type TextInput,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { colors, fonts, size, space } from '@/theme/tokens'

import { Collapsible } from './Collapsible'
import { Icon } from './Icon'
import { PinnedTop } from './PinnedTop'
import { Text } from './Text'
import { useLayout } from './useLayout'

/**
 * For a dragged row: stop the page scrolling under the finger while it is held, read how far the
 * page has scrolled, and scroll it by hand (near the screen's edge) to reach far sections.
 */
interface DragScroll {
  lock: (locked: boolean) => void
  offset: () => number
  /** `animated` scrolls smoothly to exactly `y` (which may be negative under an iOS inset). */
  scrollTo: (y: number, animated?: boolean) => void
}
const ScrollLock = createContext<DragScroll>({
  lock: () => {},
  offset: () => 0,
  scrollTo: () => {},
})
export const useDragScroll = () => useContext(ScrollLock)

interface Props {
  title?: string
  subtitle?: string
  eyebrow?: string
  back?: { label: string; href: string }
  /** Above everything else, e.g. the strip that says which meal a recipe is open for. */
  top?: React.ReactNode
  actions?: React.ReactNode
  /** Folds the back link and heading away (e.g. while a search field has the page). */
  headHidden?: boolean
  /** For a page that scrolls itself, e.g. to a section a link asked for. */
  scrollRef?: React.Ref<ScrollView>
  /** Stays at the top with the heading while the page scrolls under it, e.g. a field always in reach. */
  pinned?: React.ReactNode
  children: React.ReactNode
}

/** A page: centred column, responsive gutters, optional heading row. */
export function Screen({
  title,
  subtitle,
  eyebrow,
  back,
  top,
  actions,
  headHidden,
  scrollRef,
  pinned,
  children,
}: Props) {
  const { wide } = useLayout()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const gutter = wide ? size.gutterWide : size.gutterPhone
  // iOS insets the scroll view itself (status bar, tab bar, bottom accessory), so the content
  // must not add the top inset again. Elsewhere the inset is padding.
  const ios = Platform.OS === 'ios'
  const keyboard = useKeyboardHeight()
  const [locked, setLocked] = useState(false)
  const inner = useRef<ScrollView>(null)
  const y = useRef(0)
  const dragScroll = useRef<DragScroll>({
    lock: setLocked,
    offset: () => y.current,
    scrollTo: (to, animated) => {
      y.current = animated ? to : Math.max(0, to)
      inner.current?.scrollTo({ y: y.current, animated: !!animated })
    },
  }).current
  const setRef = (v: ScrollView | null) => {
    inner.current = v
    if (typeof scrollRef === 'function') scrollRef(v)
    else if (scrollRef) (scrollRef as React.MutableRefObject<ScrollView | null>).current = v
  }
  // Inside a tab's stack, going back pops the screen; on the web the link goes where it says.
  const goBack = (href: string) =>
    ios && router.canGoBack() ? router.back() : router.push(href as Href)
  const head = (t: string) => (
    <View style={styles.head}>
      <View style={styles.headText}>
        {eyebrow ? <Text variant="label">{eyebrow}</Text> : null}
        <Text variant={wide ? 'display' : 'h1'} accessibilityRole="header">
          {t}
        </Text>
        {subtitle ? <Text color={colors.muted}>{subtitle}</Text> : null}
      </View>
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  )
  const page = (
    <ScrollLock.Provider value={dragScroll}>
      <ScrollView
        ref={setRef}
        onScroll={(e) => {
          y.current = e.nativeEvent.contentOffset.y
        }}
        scrollEventThrottle={16}
        style={styles.scroll}
        scrollEnabled={!locked}
        contentContainerStyle={{
          paddingHorizontal: gutter,
          paddingTop: pinned ? space.lg : (wide ? space.xxl : space.xl) + (ios ? 0 : insets.top),
          paddingBottom: space.huge * 1.5 + keyboard,
        }}
        keyboardShouldPersistTaps="handled"
        // A drag puts the keyboard away to see the whole list.
        keyboardDismissMode={ios ? 'interactive' : 'on-drag'}
        contentInsetAdjustmentBehavior={ios ? 'automatic' : undefined}
      >
        <View style={styles.inner}>
          {top}
          {back ? (
            <Pressable
              accessibilityRole="link"
              onPress={() => goBack(back.href)}
              style={styles.back}
            >
              <View style={styles.backInner}>
                <Icon name="back" size={16} color={colors.accent} />
                <Text variant="small" color={colors.accent} style={styles.backText}>
                  {back.label}
                </Text>
              </View>
            </Pressable>
          ) : null}
          {title && headHidden !== undefined ? (
            // The gap after the heading folds with it: it is padding inside, cancelled outside.
            <View style={styles.foldOuter}>
              <Collapsible open={!headHidden} duration={320}>
                <View style={styles.foldInner}>{head(title)}</View>
              </Collapsible>
            </View>
          ) : title && !pinned ? (
            head(title)
          ) : null}
          {children}
        </View>
      </ScrollView>
    </ScrollLock.Provider>
  )
  if (!pinned) return page
  const bar = (
    <PinnedTop>
      <View
        style={[
          styles.pinned,
          { paddingHorizontal: gutter, paddingTop: wide ? space.xl : space.md },
        ]}
      >
        <View style={[styles.inner, styles.pinnedInner]}>
          {title ? head(title) : null}
          {pinned}
        </View>
      </View>
    </PinnedTop>
  )
  // iOS finds the page for its tab bar by looking at first children only, so there the page comes first.
  return ios ? (
    <View style={styles.pagePinnedIos}>
      {page}
      {bar}
    </View>
  ) : (
    <View style={styles.pagePinned}>
      {bar}
      {page}
    </View>
  )
}

/**
 * For a field low on the page: scrolls it clear of the keyboard when it is focused. Put `ref` and
 * `onFocus` on the TextInput. The page already makes room for the keyboard (see `useKeyboardHeight`);
 * this moves the field into that room. Only iOS needs it: on Android `WindowFrame` shrinks the page and the web
 * browser scrolls a focused field into view itself.
 */
export function useRevealOnFocus() {
  const { offset, scrollTo } = useDragScroll()
  const ref = useRef<TextInput>(null)
  const onFocus = () => {
    if (Platform.OS !== 'ios') return
    const reveal = (keyboardTop: number) =>
      ref.current?.measureInWindow((_x, y, _w, h) => {
        const over = y + h + space.lg - keyboardTop
        if (over > 0) scrollTo(offset() + over, true)
      })
    const up = Keyboard.metrics()
    if (up) {
      // Moving between fields: the keyboard is already up and the page already has its room.
      reveal(up.screenY)
      return
    }
    const sub = Keyboard.addListener('keyboardDidShow', (e) => {
      sub.remove()
      clearTimeout(giveUp)
      reveal(e.endCoordinates.screenY)
    })
    // A hardware keyboard never shows one.
    const giveUp = setTimeout(() => sub.remove(), 1500)
  }
  return { ref, onFocus }
}

/**
 * iOS: the keyboard's height while it is up, added as room at the end of the page so whatever is
 * under a field (search results) can scroll clear of it. Not `automaticallyAdjustKeyboardInsets`:
 * that also resets the scroll offset it saw when the keyboard opened, which fights a page that
 * changes its own layout on focus (the Recipes search folds its heading away) and makes the
 * content overshoot, then snap back on the next layout. Padding leaves the offset alone.
 */
function useKeyboardHeight() {
  const [height, setHeight] = useState(0)
  useEffect(() => {
    if (Platform.OS !== 'ios') return
    const show = Keyboard.addListener('keyboardWillShow', (e) => setHeight(e.endCoordinates.height))
    const hide = Keyboard.addListener('keyboardWillHide', () => setHeight(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  return height
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.ground },
  inner: { width: '100%', maxWidth: size.maxContent, alignSelf: 'center', gap: space.xl },
  pagePinned: { flex: 1, backgroundColor: colors.ground },
  pagePinnedIos: { flex: 1, flexDirection: 'column-reverse', backgroundColor: colors.ground },
  pinned: {
    paddingBottom: space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  pinnedInner: { gap: space.sm },
  head: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: space.md,
  },
  // Without a cap, a wrapping row of buttons sizes to its content and runs off a narrow screen.
  actions: { maxWidth: '100%' },
  headText: { flexShrink: 1, gap: 4 },
  foldOuter: { marginBottom: -space.xl },
  foldInner: { paddingBottom: space.xl },
  backInner: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  backText: { fontFamily: fonts.bodySemiBold },
  back: { minHeight: size.touch, justifyContent: 'center', marginBottom: -space.lg },
})
