import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Animated, Easing, type View } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'

import { gapIndex } from './model'

/** Short, one decisive ease-out, no overshoot. */
const SETTLE = 150
const EASE = Easing.out(Easing.cubic)
/** How long a dropped row waits for the list to take its new order before it goes back. */
const WAIT = 400

const rect = (v: View | null | undefined): { top: number; height: number } | null =>
  v
    ? (
        v as unknown as { getBoundingClientRect: () => { top: number; height: number } }
      ).getBoundingClientRect()
    : null

interface Drag {
  id: string
  ids: string[]
  heights: number[]
  from: number
  to: number
}

/**
 * A list whose rows are dragged into order. The held row follows the finger and the others step aside.
 * When dropped it stays where it was let go until the new order renders; in that same commit (a layout
 * effect, before anything is drawn) each row's offset is corrected to where it was on screen, and it
 * glides from there into its slot, so nothing jumps.
 *
 * Put `rowRef(id)` on a plain View around each row and `slide(id)` in an Animated.View inside it;
 * optionally the same for the blocks (sections) rows can move between, with `blockRef` / `slide(key)`.
 * Offsets are driven from JS on purpose: native-driven ones do not land in the same frame as layout.
 *
 * `layout` is each block's row ids, in order; it must change whenever a row's place does.
 */
export function useReorder(layout: { block: string; ids: string[] }[]) {
  const reduce = useReducedMotion()
  const rows = useRef(new Map<string, View>())
  const blocks = useRef(new Map<string, View>())
  const slides = useRef(new Map<string, Animated.Value>())
  const drag = useRef<Drag | null>(null)
  /** After a drop: what was on screen where, until the list has settled. */
  const seen = useRef<{
    held: string
    blocks: Map<string, number>
    rows: Map<string, number>
  } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const frame = useRef<number | undefined>(undefined)
  const lift = useRef(new Animated.Value(0)).current
  /** The row held or still settling: drawn above the others. */
  const [held, setHeld] = useState<string | null>(null)

  const slide = (id: string) => {
    let v = slides.current.get(id)
    if (!v) slides.current.set(id, (v = new Animated.Value(0)))
    return v
  }
  /** Stops a slide and says where it is. */
  const at = (id: string) => {
    let now = 0
    slide(id).stopAnimation((v) => {
      now = v
    })
    return now
  }
  const glide = (v: Animated.Value, toValue: number) =>
    Animated.timing(v, {
      toValue,
      duration: reduce ? 0 : SETTLE,
      easing: EASE,
      useNativeDriver: false,
    }).start()
  const later = (ms: number, fn: () => void) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(fn, ms)
  }
  const rest = () => {
    seen.current = null
    slides.current.forEach((v) => glide(v, 0))
    glide(lift, 0)
    later(SETTLE + 50, () => setHeld(null))
  }
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      if (frame.current !== undefined) cancelAnimationFrame(frame.current)
    },
    [],
  )

  /** The top of each row, within its block; and of each block, in the window; as laid out (no offsets). */
  const tops = () => {
    const b = new Map<string, number>()
    const r = new Map<string, number>()
    for (const { block, ids } of layout) {
      const box = rect(blocks.current.get(block))
      const raw = box?.top ?? 0
      b.set(block, box ? raw - at(block) : 0)
      for (const id of ids) {
        const row = rect(rows.current.get(id))
        if (row) r.set(id, row.top - raw)
      }
    }
    return { blocks: b, rows: r }
  }
  const blockOf = (id: string) => layout.find((l) => l.ids.includes(id))?.block ?? ''

  const key = layout.map((l) => `${l.block}:${l.ids.join()}`).join('|')
  useLayoutEffect(() => {
    const was = seen.current
    if (!was) return
    const now = tops()
    now.blocks.forEach((top, block) => {
      if (!blocks.current.has(block)) return
      slide(block).setValue((was.blocks.get(block) ?? top) - top)
    })
    now.rows.forEach((top, id) => {
      if (id === was.held) return
      const before = was.rows.get(id)
      if (before !== undefined) slide(id).setValue(before - top)
    })
    // The held row may have changed blocks, so it is placed in the window.
    const block = blockOf(was.held)
    const top = now.rows.get(was.held)
    const before = was.rows.get(was.held)
    if (top !== undefined && before !== undefined)
      slide(was.held).setValue(before - top - (now.blocks.get(block) ?? 0) - at(block))
    // Until the next frame a second change (the section, then the order) is corrected the same way.
    if (frame.current !== undefined) cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      rest()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return {
    held,
    lift,
    slide,
    rowRef: (id: string) => (v: View | null) => {
      if (v) rows.current.set(id, v)
      else rows.current.delete(id)
    },
    blockRef: (block: string) => (v: View | null) => {
      if (v) blocks.current.set(block, v)
      else blocks.current.delete(block)
    },
    rowBox: (id: string) => rect(rows.current.get(id)),
    blockBox: (block: string) => rect(blocks.current.get(block)),
    /** The held row is `dy` from its place among `ids`. */
    move: (id: string, ids: string[], dy: number) => {
      let d = drag.current
      if (!d || d.id !== id) {
        clearTimeout(timer.current)
        seen.current = null
        slides.current.forEach((v, k) => k !== id && glide(v, 0))
        const from = ids.indexOf(id)
        const heights = ids.map((x) => rect(rows.current.get(x))?.height ?? 0)
        d = drag.current = { id, ids, heights, from, to: from }
        setHeld(id)
        glide(lift, 1)
      }
      slide(id).stopAnimation()
      slide(id).setValue(dy)
      const to = gapIndex(d.heights, d.from, dy)
      if (to === d.to) return
      d.to = to
      const { from, heights } = d
      d.ids.forEach((x, i) => {
        if (i === from) return
        const aside = i > from && i <= to ? -1 : i < from && i >= to ? 1 : 0
        glide(slide(x), aside * heights[from])
      })
    },
    /** Where the held row would land among its own rows: the id of the row there now (its own: no move). */
    target: () => (drag.current ? drag.current.ids[drag.current.to] : undefined),
    /** Let go with nothing to change: everything glides back. */
    cancel: () => {
      if (!drag.current) return
      drag.current = null
      rest()
    },
    /** Let go, and the order is about to change: hold still until it does. Call before changing it. */
    drop: () => {
      const d = drag.current
      if (!d) return
      drag.current = null
      const t = tops()
      const r = new Map<string, number>()
      t.rows.forEach((top, id) => r.set(id, top + at(id)))
      const block = t.blocks.get(blockOf(d.id)) ?? 0
      // The held row in the window, the others within their blocks.
      r.set(d.id, (r.get(d.id) ?? 0) + block)
      seen.current = { held: d.id, blocks: t.blocks, rows: r }
      later(WAIT, () => seen.current && rest())
    },
  }
}

export type Reorder = ReturnType<typeof useReorder>
