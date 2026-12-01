import { useEffect, useRef } from 'react'
import { Dimensions, PanResponder, Platform } from 'react-native'

import { useDragScroll } from '@/components/Screen'

interface DragHandlers {
  /** Held, `dy` from its place (the finger's travel plus how far the page scrolled). 0 when grabbed. */
  onMove: (dy: number) => void
  /** Let go after moving, with the finger at `pageY` in the window. */
  onDrop: (pageY: number) => void
  /** Let go without moving, or the drag was taken away. */
  onCancel: () => void
  /** A tap on the handle that did not move the row. */
  onTap?: () => void
}

/** Drag a row by its handle. What the row looks like meanwhile is the list's (`useReorder`). */
export function useDragRow(on: DragHandlers) {
  const latest = useRef(on)
  latest.current = on
  // When a drag last ended: the click the browser sends after the mouse comes up is not a tap.
  const endedAt = useRef(0)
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
  const show = () =>
    latest.current.onMove(held.current.dy + pageRef.current.offset() - held.current.start)
  const stop = () => {
    if (held.current.timer) clearInterval(held.current.timer)
    held.current.timer = null
    pageRef.current.lock(false)
  }
  useEffect(
    () => () => {
      // Gone while held (not: moved to another section by its own drop).
      if (held.current.timer) latest.current.onCancel()
      stop()
    },
    [],
  )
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
        latest.current.onMove(0)
      },
      onPanResponderMove: (_, g) => {
        held.current.dy = g.dy
        held.current.moveY = g.moveY
        if (Math.abs(g.dx) >= 5 || Math.abs(g.dy) >= 5) held.current.moved = true
        show()
      },
      onPanResponderRelease: (_, g) => {
        stop()
        if (held.current.moved) {
          endedAt.current = Date.now()
          latest.current.onDrop(g.moveY || held.current.moveY)
          return
        }
        latest.current.onCancel()
        // A press that never moved is a tap (on the web the click's, which the handle handles itself).
        latest.current.onTap?.()
      },
      onPanResponderTerminate: () => {
        stop()
        latest.current.onCancel()
      },
    }),
  ).current
  return {
    handlers: pan.panHandlers,
    /** True just after a drag ended, so the click that follows it can be ignored. */
    justDragged: () => Date.now() - endedAt.current < 400,
  }
}

/** Web: the handle shows a grab cursor and does not scroll or select text. */
export const handleWeb =
  Platform.OS === 'web'
    ? ({ cursor: 'grab', touchAction: 'none', userSelect: 'none' } as object)
    : {}
