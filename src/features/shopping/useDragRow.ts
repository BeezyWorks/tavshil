import { useEffect, useRef, useState } from 'react'
import { Dimensions, PanResponder, Platform, type LayoutChangeEvent } from 'react-native'

import { useDragScroll } from '@/components/Screen'

/**
 * Drag a row by its handle. While held the row follows the finger (`dy`); on release `onDrop` gets
 * how far it moved, the row's height and where the finger let go (`pageY`, in the window), and the
 * list decides where that lands.
 */
export function useDragRow(
  onDrop?: (dy: number, height: number, pageY: number) => void,
  /** A tap on the handle that did not move the row. */
  onTap?: () => void,
) {
  const [dy, setDy] = useState<number | null>(null)
  const height = useRef(56)
  const latest = useRef(onDrop)
  latest.current = onDrop
  const tap = useRef(onTap)
  tap.current = onTap
  const page = useDragScroll()
  const pageRef = useRef(page)
  pageRef.current = page
  // While held: the finger's own travel (`g`) plus how far the page has scrolled since it grabbed.
  const held = useRef({
    dy: 0,
    moveY: 0,
    moved: false,
    start: 0,
    timer: null as ReturnType<typeof setInterval> | null,
  })
  const show = () => setDy(held.current.dy + pageRef.current.offset() - held.current.start)
  const stop = () => {
    if (held.current.timer) clearInterval(held.current.timer)
    held.current.timer = null
    pageRef.current.lock(false)
  }
  useEffect(() => stop, [])
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (_, g) => {
        const h = held.current
        h.dy = 0
        h.moved = false
        // Where the finger is now, so the page does not scroll for a press that has not moved.
        h.moveY = g.y0
        h.start = pageRef.current.offset()
        pageRef.current.lock(true)
        // Near the top or bottom of the window the page scrolls by itself, so a far section is reachable.
        h.timer = setInterval(() => {
          const edge = 90
          const bottom = Dimensions.get('window').height
          const step =
            h.moveY < edge
              ? -(edge - h.moveY) / 6
              : h.moveY > bottom - edge
                ? (h.moveY - (bottom - edge)) / 6
                : 0
          if (!step) return
          pageRef.current.scrollTo(pageRef.current.offset() + step)
          show()
        }, 16)
        setDy(0)
      },
      onPanResponderMove: (_, g) => {
        held.current.dy = g.dy
        held.current.moveY = g.moveY
        if (Math.abs(g.dx) >= 5 || Math.abs(g.dy) >= 5) held.current.moved = true
        show()
      },
      onPanResponderRelease: (_, g) => {
        stop()
        setDy(null)
        // A press that never moved is a tap, whatever the gesture reports for it.
        if (!held.current.moved && tap.current) return tap.current()
        // On the web a press with no move is the click's, which the handle handles itself.
        if (!held.current.moved && Platform.OS === 'web') return
        latest.current?.(g.dy, height.current, g.moveY || held.current.moveY)
      },
      onPanResponderTerminate: () => {
        stop()
        setDy(null)
      },
    }),
  ).current
  return {
    /** How far the row is held from its place; null when not dragging. */
    dy,
    /** The row's own height, for the rows around it to make room. */
    height: height.current,
    handlers: pan.panHandlers,
    onLayout: (e: LayoutChangeEvent) => {
      height.current = e.nativeEvent.layout.height
    },
  }
}

/** The index a row dropped `dy` away lands on, in a list of `count` rows about `height` tall. */
export const dropIndex = (index: number, count: number, dy: number, height: number): number =>
  Math.max(0, Math.min(count - 1, index + Math.round(dy / height)))

/** Web: the handle shows a grab cursor and does not scroll or select text. */
export const handleWeb =
  Platform.OS === 'web'
    ? ({ cursor: 'grab', touchAction: 'none', userSelect: 'none' } as object)
    : {}
