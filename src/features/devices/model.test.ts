import { describe, expect, it, vi } from 'vitest'

import type { CookTimerEntry } from '@/features/cook/timers'

import {
  applyWatchCommand,
  deviceCredentials,
  parseWatchCommand,
  watchContext,
  watchTimers,
  watchUpNext,
  type TimerControls,
} from './model'

const entry = (over: Partial<CookTimerEntry> = {}): CookTimerEntry => ({
  id: 'v1:2',
  versionId: 'v1',
  stepIndex: 2,
  label: 'Simmer',
  totalSec: 600,
  endsAt: null,
  leftSec: 600,
  recipeTitle: 'Brisket',
  scale: 1.5,
  ...over,
})

const NOW = 1_764_460_000_000

describe('watchTimers', () => {
  it('maps each timer with its status', () => {
    const timers = watchTimers(
      [
        entry(),
        entry({ id: 'a', endsAt: NOW + 300_000, leftSec: 0 }),
        entry({ id: 'b', leftSec: 240 }),
        entry({ id: 'c', endsAt: NOW - 1000, leftSec: 0 }),
      ],
      NOW,
      (e, now) => e.id === 'c' && now > 0,
    )
    expect(timers.map((t) => t.status)).toEqual(['idle', 'running', 'paused', 'done'])
    expect(timers[1]).toEqual({
      id: 'a',
      label: 'Simmer',
      recipeTitle: 'Brisket',
      endsAt: NOW + 300_000,
      leftSec: 0,
      totalSec: 600,
      status: 'running',
      ringing: false,
      quiet: false,
    })
    expect(timers[3].ringing).toBe(true)
    // Sync Timers rings it, so the Watch must not.
    expect(watchTimers([entry({ quiet: true })], NOW, () => false)[0].quiet).toBe(true)
  })
})

describe('watchUpNext', () => {
  it('keeps the card, drops the plan link', () => {
    expect(
      watchUpNext({
        kicker: 'Tonight’s dinner · 7:00',
        title: 'Silan chicken',
        sub: 'Start at 4:30 · 6 people',
        cookUrl: 'tavshil://cook/v1',
        url: 'tavshil://?show=todo&meal=m1',
      }),
    ).toEqual({
      kicker: 'Tonight’s dinner · 7:00',
      title: 'Silan chicken',
      sub: 'Start at 4:30 · 6 people',
      cookUrl: 'tavshil://cook/v1',
    })
    expect(watchUpNext(null)).toBeNull()
  })
})

describe('deviceCredentials', () => {
  it('needs a key', () => {
    expect(
      deviceCredentials({ apiUrl: 'https://x', key: null, keyId: null, householdTimeZone: 'UTC' }),
    ).toBeNull()
  })
  it('carries the household zone, null while unknown', () => {
    expect(
      deviceCredentials({
        apiUrl: 'https://x',
        key: 'tsk_1',
        keyId: 'k1',
        householdTimeZone: undefined,
      }),
    ).toEqual({ apiUrl: 'https://x', key: 'tsk_1', keyId: 'k1', householdTimeZone: null })
  })
})

describe('watchContext', () => {
  it('only includes the parts given, so the rest is kept on the Watch', () => {
    expect(watchContext({ timers: [] }, NOW)).toEqual({ v: 1, sentAt: NOW, timers: [] })
    expect(watchContext({ upNext: null }, NOW)).toEqual({ v: 1, sentAt: NOW, upNext: null })
  })
})

describe('parseWatchCommand', () => {
  it('reads a timer command', () => {
    expect(parseWatchCommand({ timer: { action: 'pause', id: 'v1:2' } })).toEqual({
      action: 'pause',
      id: 'v1:2',
    })
  })
  it('silence needs no id', () => {
    expect(parseWatchCommand({ timer: { action: 'silence' } })).toEqual({
      action: 'silence',
      id: null,
    })
  })
  it('rejects anything else', () => {
    expect(parseWatchCommand(null)).toBeNull()
    expect(parseWatchCommand({ timer: { action: 'explode', id: 'x' } })).toBeNull()
    expect(parseWatchCommand({ timer: { action: 'pause' } })).toBeNull()
    expect(parseWatchCommand({ other: 1 })).toBeNull()
  })
})

describe('applyWatchCommand', () => {
  const controls = (): TimerControls => ({
    start: vi.fn(),
    pause: vi.fn(),
    addMinute: vi.fn(),
    silence: vi.fn(),
    clear: vi.fn(),
  })

  it('resumes by starting the existing timer', () => {
    const c = controls()
    expect(applyWatchCommand({ action: 'resume', id: 'v1:2' }, [entry()], c)).toBe(true)
    expect(c.start).toHaveBeenCalledWith({
      versionId: 'v1',
      stepIndex: 2,
      label: 'Simmer',
      totalSec: 600,
      recipeTitle: 'Brisket',
      scale: 1.5,
    })
  })
  it('pauses, adds a minute, clears and silences', () => {
    const c = controls()
    applyWatchCommand({ action: 'pause', id: 'v1:2' }, [entry()], c)
    applyWatchCommand({ action: 'addMinute', id: 'v1:2' }, [entry()], c)
    applyWatchCommand({ action: 'clear', id: 'v1:2' }, [entry()], c)
    applyWatchCommand({ action: 'silence', id: null }, [], c)
    expect(c.pause).toHaveBeenCalledWith('v1:2')
    expect(c.addMinute).toHaveBeenCalledWith('v1:2')
    expect(c.clear).toHaveBeenCalledWith('v1:2')
    expect(c.silence).toHaveBeenCalled()
  })
  it('ignores a timer that is gone', () => {
    const c = controls()
    expect(applyWatchCommand({ action: 'pause', id: 'gone' }, [entry()], c)).toBe(false)
    expect(c.pause).not.toHaveBeenCalled()
  })
})
