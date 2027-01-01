import { expect, it } from 'vitest'

import type { RunSummary, WeekDay } from '@/lib/api/types'

import { buildSegments, splitPast } from './model'

const day = (date: string, runKey?: string) =>
  ({ date, holyDay: runKey ? { runKey, label: '' } : null }) as unknown as WeekDay

it('folds away the days that are over, and keeps a holy-day block until it has ended', () => {
  const runs = [{ key: 'yt' }] as RunSummary[]
  const segs = buildSegments(
    [day('2026-09-27'), day('2026-09-28', 'yt'), day('2026-09-29', 'yt'), day('2026-09-30')],
    runs,
  )
  const counts = (today: string) => {
    const { past, rest } = splitPast(segs, today)
    return [past.length, rest.length]
  }
  expect(counts('2026-09-27')).toEqual([0, 3])
  expect(counts('2026-09-29')).toEqual([1, 2])
  expect(counts('2026-09-30')).toEqual([2, 1])
})
