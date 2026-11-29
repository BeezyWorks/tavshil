import { useRef, useState } from 'react'
import { PanResponder, Platform, type LayoutChangeEvent } from 'react-native'

/**
 * Drag a row by its handle. While held the row follows the finger (`dy`); on release `onDrop` gets
 * how far it moved, the row's height and where the finger let go (`pageY`, in the window), and the
 * list decides where that lands.
 */
export function useDragRow(onDrop?: (dy: number, height: number, pageY: number) => void) {
  const [dy, setDy] = useState<number | null>(null)
  const height = useRef(56)
  const latest = useRef(onDrop)
  latest.current = onDrop
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => setDy(0),
      onPanResponderMove: (_, g) => setDy(g.dy),
      onPanResponderRelease: (_, g) => {
        setDy(null)
        latest.current?.(g.dy, height.current, g.moveY)
      },
      onPanResponderTerminate: () => setDy(null),
    }),
  ).current
  return {
    /** How far the row is held from its place; null when not dragging. */
    dy,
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
