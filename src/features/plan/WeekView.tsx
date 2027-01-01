import React, { useMemo, useState } from 'react'
import Animated, { LinearTransition } from 'react-native-reanimated'
import { Pressable, StyleSheet, View } from 'react-native'

import { Card, Loading, Text, useLayout } from '@/components'
import { usePrep, useWeek } from '@/lib/api/hooks'
import type { ISODate, MealCard, PlanView, PrepDay, RunSummary, WeekDay } from '@/lib/api/types'
import { addDays, clockMinutes, dayNum, toDate, weekdayName } from '@/lib/dates'
import { PLAN } from '@/lib/strings'
import { colors, fonts, radius, size, space } from '@/theme/tokens'

import {
  buildSegments,
  clockShort,
  headerKicker,
  holyMeals,
  isThisWeek,
  prepNote,
  runMealLabels,
  splitPast,
  type Segment,
} from './model'
import {
  DragProvider,
  dragSwallowsPress,
  isWeeknightDinner,
  useDragging,
  useDropZone,
  useLifted,
} from './drag'
import { Pager } from './Pager'
import { usePlanCtx } from './PlanContext'
import { rangeLabel, type Go, type HeaderProps } from './PlanHeader'
import { ColumnMeal, PhoneMeal } from './Slots'

/** The header for the week on screen: `This week` or its dates, and whether it holds today. */
export function useWeekHeader(week?: ISODate): HeaderProps {
  const view = useWeek(week).data
  return {
    view: 'week',
    kicker: view ? headerKicker(view) : undefined,
    title: view
      ? isThisWeek(view)
        ? PLAN.thisWeek
        : rangeLabel(view.from, view.to, view.today)
      : '',
    week: view?.from,
    today: view?.today,
    current: view ? isThisWeek(view) : true,
  }
}

/** The Plan tab's week: the days, paged (a grouped list on phones, seven columns when wide). */
export function WeekBody({ week, go }: { week?: ISODate; go: Go }) {
  const { wide } = useLayout()
  const q = useWeek(week)
  const view = q.data
  const prep = usePrep()
  if (q.error)
    return (
      <Card tone="danger">
        <Text color={colors.danger}>{(q.error as Error).message}</Text>
      </Card>
    )
  if (!view) return <Loading />
  return (
    <DragProvider>
      <Pager
        index={weekIndex(view.from)}
        onPage={(d) => go({ week: addDays(view.from, 7 * d) })}
        renderPage={(i) => (
          <WeekPage
            from={addDays(view.from, 7 * (i - weekIndex(view.from)))}
            fallback={i === weekIndex(view.from) ? view : undefined}
            wide={wide}
            prep={prep.data ?? []}
          />
        )}
      />
    </DragProvider>
  )
}

/** Weeks numbered from the epoch, for the pager. */
const weekIndex = (from: ISODate) => Math.round(toDate(from).getTime() / (7 * 86_400_000))

/** One week's days; the pager renders the weeks either side too, so they are loaded before they slide in. */
function WeekPage({
  from,
  fallback,
  wide,
  prep,
}: {
  from: ISODate
  fallback?: PlanView
  wide: boolean
  prep: PrepDay[]
}) {
  const q = useWeek(from)
  const view = q.data && q.data.from === from ? q.data : fallback
  if (!view) return <View style={styles.pageLoading} />
  return wide ? <WideWeek view={view} prep={prep} /> : <PhoneWeek view={view} prep={prep} />
}

// ---- Phone ----

type Block =
  { kind: 'days'; days: WeekDay[] } | { kind: 'run'; seg: Extract<Segment, { kind: 'run' }> }

/** Consecutive plain days share one white group. */
function toBlocks(segs: Segment[]): Block[] {
  const blocks: Block[] = []
  for (const s of segs) {
    if (s.kind === 'run') blocks.push({ kind: 'run', seg: s })
    else {
      const last = blocks[blocks.length - 1]
      if (last?.kind === 'days') last.days.push(s.day)
      else blocks.push({ kind: 'days', days: [s.day] })
    }
  }
  return blocks
}

function PhoneWeek({ view, prep }: { view: PlanView; prep: PrepDay[] }) {
  const labels = useMemo(() => runMealLabels(view.runs), [view.runs])
  const dragging = useDragging()
  // This week starts at today; the days that are over fold into one row above it.
  const { past, rest } = useMemo(() => {
    const segs = buildSegments(view.days, view.runs)
    return isThisWeek(view) ? splitPast(segs, view.today) : { past: [], rest: segs }
  }, [view])
  const [showPast, setShowPast] = useState(false)
  const draw = (b: Block, i: number) =>
    b.kind === 'days' ? (
      <DayGroup key={b.days[0].date} days={b.days} dragging={dragging}>
        {b.days.map((d, j) => (
          <PhoneDay key={d.date} day={d} first={j === 0} prep={prep} labels={labels} view={view} />
        ))}
      </DayGroup>
    ) : (
      <RunSection key={b.seg.run.key + i} seg={b.seg} view={view} />
    )
  return (
    <View style={styles.phone}>
      {past.length ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showPast }}
          onPress={() => setShowPast(!showPast)}
          style={styles.earlier}
        >
          <Text variant="small">{PLAN.earlier}</Text>
          <Text variant="small">{showPast ? '▴' : '▾'}</Text>
        </Pressable>
      ) : null}
      {showPast ? toBlocks(past).map(draw) : null}
      {toBlocks(rest).map(draw)}
    </View>
  )
}

/** The weeknight dinner already on a day, which a dropped dinner trades places with. */
const dinnerOf = (day: WeekDay) => day.meals.find(isWeeknightDinner)?.id ?? null

/** A night takes a dropped dinner unless it is a holy day or its dinner is a holy-day meal. */
const canTake = (day: WeekDay) =>
  !day.eve && !day.holyDay && day.meals.filter((m) => m.slot === 'dinner').every(isWeeknightDinner)

/** One white group of days. While a dinner travels it stops clipping, and rises above the groups after it. */
function DayGroup({
  days,
  dragging,
  children,
}: {
  days: WeekDay[]
  dragging: boolean
  children: React.ReactNode
}) {
  const lifted = useLifted(days.map((d) => d.date))
  return (
    <Animated.View
      layout={LinearTransition.duration(160)}
      style={[styles.group, dragging && { overflow: 'visible' }, lifted && { zIndex: 20 }]}
    >
      {children}
    </Animated.View>
  )
}

function PhoneDay({
  day,
  first,
  prep,
  labels,
  view,
}: {
  day: WeekDay
  first: boolean
  prep: PrepDay[]
  labels: Map<string, string>
  view: PlanView
}) {
  const { addMeal } = usePlanCtx()
  const tasks = prep
    .filter((p) => p.date === day.date)
    .flatMap((p) => p.tasks.filter((t) => !t.done))
  const hasDinner = day.meals.some((m) => m.slot === 'dinner')
  const note = prepNote(tasks, labels, true)
  const from =
    day.eve && tasks.length
      ? tasks.map((t) => t.time).sort((a, b) => (clockMinutes(a) ?? 0) - (clockMinutes(b) ?? 0))[0]
      : ''
  const today = day.date === view.today
  // Past meals are read-only, so there is nothing to add.
  const over = day.date < view.today
  const { ref, overlay } = useDropZone(day.date, canTake(day), dinnerOf(day))
  const lifted = useLifted(day.date)
  return (
    <>
      {first ? null : <View style={styles.hair} />}
      <Animated.View
        ref={ref as never}
        layout={LinearTransition.duration(160)}
        style={[
          styles.dayRow,
          today && { backgroundColor: colors.todayTint },
          lifted && { zIndex: 20 },
        ]}
      >
        {overlay}
        <View style={styles.date}>
          <Text style={styles.dow}>{weekdayName(day.date, true)}</Text>
          <Text style={[styles.num, today && { color: colors.accent }]}>{dayNum(day.date)}</Text>
        </View>
        <View style={styles.meals}>
          {day.meals.map((m) => (
            <PhoneMeal key={m.id ?? m.name} meal={m} />
          ))}
          {hasDinner || day.eve || over ? null : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Add dinner on ${weekdayName(day.date)}`}
              onPress={() => addMeal(day.date, 'dinner')}
              style={styles.addRow}
            >
              <Text style={styles.slotMuted}>Dinner</Text>
              <Text style={styles.addText}>{PLAN.add}</Text>
            </Pressable>
          )}
          {day.eve && day.candleLighting ? (
            <Text style={styles.note}>{`Candles ${day.candleLighting.text}`}</Text>
          ) : null}
          {day.holidays.slice(0, 2).map((h) => (
            <Text key={h.name} style={styles.note}>
              {h.name}
            </Text>
          ))}
          {note ? (
            <Text style={styles.note}>{from ? `${note} from ${clockShort(from)}` : note}</Text>
          ) : null}
        </View>
        {/* A day still without dinner has its own Add; one button a day is enough. */}
        {(hasDinner || day.eve) && !over ? <PlusButton date={day.date} /> : null}
      </Animated.View>
    </>
  )
}

function PlusButton({ date, slot }: { date: ISODate; slot?: MealCard['slot'] }) {
  const { addMeal } = usePlanCtx()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Add a meal on ${weekdayName(date)} ${dayNum(date)}`}
      onPress={() => addMeal(date, slot)}
      style={styles.plus}
    >
      <Text style={styles.plusText}>+</Text>
    </Pressable>
  )
}

/** `SHABBAT · CANDLES FRI 4:16` over a group of that holy day's meals. */
function RunSection({ seg, view }: { seg: Extract<Segment, { kind: 'run' }>; view: PlanView }) {
  const dates = new Set(seg.days.map((d) => d.date))
  const cols = seg.run.holyDays.filter((h) => dates.has(h.date))
  const eve = view.days.find((d) => d.eve?.runKey === seg.run.key && d.candleLighting)
  const head = [
    seg.run.title,
    eve ? `candles ${weekdayName(eve.date, true)} ${eve.candleLighting!.text}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {head.toUpperCase()}
      </Text>
      <View style={styles.group}>
        {cols.map((h, i) => (
          <React.Fragment key={h.date}>
            {i ? <View style={styles.hair} /> : null}
            <View style={styles.runDay}>
              {cols.length > 1 ? <Text style={styles.runLabel}>{h.label}</Text> : null}
              {h.meals.map((m) => (
                <PhoneMeal key={m.id ?? `${m.date}-${m.slot}`} meal={m} slotWidth={88} people />
              ))}
            </View>
          </React.Fragment>
        ))}
      </View>
    </View>
  )
}

// ---- Wide ----

function WideWeek({ view, prep }: { view: PlanView; prep: PrepDay[] }) {
  const labels = useMemo(() => runMealLabels(view.runs), [view.runs])
  const dragging = useDragging()
  return (
    <View style={[styles.grid, dragging && { overflow: 'visible' }]}>
      {view.days.map((d, i) => (
        <Column
          key={d.date}
          day={d}
          last={i === view.days.length - 1}
          view={view}
          prep={prep}
          labels={labels}
        />
      ))}
    </View>
  )
}

function Column({
  day,
  last,
  view,
  prep,
  labels,
}: {
  day: WeekDay
  last: boolean
  view: PlanView
  prep: PrepDay[]
  labels: Map<string, string>
}) {
  const { openEve, selectDay, day: picked, selected } = usePlanCtx()
  const today = day.date === view.today
  const holy = !!day.holyDay
  const on = !selected && picked === day.date
  const meals = holy ? holyMeals(day, view.runs) : day.meals
  const tasks = prep
    .filter((p) => p.date === day.date)
    .flatMap((p) => p.tasks.filter((t) => !t.done))
  const note = [
    day.eve && day.candleLighting ? `Candles ${day.candleLighting.text}` : '',
    prepNote(tasks, labels, false),
  ]
    .filter(Boolean)
    .join(' · ')
  const { ref, overlay } = useDropZone(day.date, canTake(day), dinnerOf(day))
  const lifted = useLifted(day.date)
  const tint = today ? colors.todayTint : holy ? colors.holyTint : undefined
  const accent = today ? colors.accent : holy ? colors.info : undefined
  return (
    // The whole column picks the day for the panel beside the week; its meals and "+ Meal" keep their own taps.
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={`${weekdayName(day.date)} ${dayNum(day.date)}: show the day's prep`}
      accessibilityState={{ selected: on }}
      onPress={() => {
        if (!dragSwallowsPress()) selectDay(day.date)
      }}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.column,
        !last && styles.columnRule,
        tint && { backgroundColor: tint },
        hovered && !on && styles.columnHover,
        lifted && { zIndex: 20 },
      ]}
    >
      {overlay}
      {on ? <View pointerEvents="none" style={styles.columnOn} /> : null}
      <View>
        <Text
          style={[styles.colLabel, accent && { color: accent, fontFamily: fonts.bodySemiBold }]}
        >
          {today ? 'Today' : holy ? day.holyDay!.label : weekdayName(day.date, true)}
        </Text>
        <Text style={[styles.colNum, accent && { color: accent }]}>{dayNum(day.date)}</Text>
      </View>
      {meals.map((m) => (
        <ColumnMeal key={m.id ?? `${m.date}-${m.slot}`} meal={m} />
      ))}
      {day.eve && !holy ? (
        <Pressable accessibilityRole="link" onPress={() => openEve(day.eve!)} style={{ gap: 1 }}>
          <Text style={styles.eveText}>{`${day.eve.mealName} →`}</Text>
        </Pressable>
      ) : null}
      {day.holidays.slice(0, 2).map((h) => (
        <Text
          key={h.name}
          style={[styles.colNote, h.kind === 'civil' && { fontStyle: 'italic' }]}
          numberOfLines={1}
        >
          {h.name}
        </Text>
      ))}
      {note ? <Text style={styles.colNote}>{note}</Text> : null}
      <View style={{ flexGrow: 1 }} />
    </Pressable>
  )
}

const styles = StyleSheet.create({
  pageLoading: { minHeight: 360 },
  phone: { gap: space.sm },
  earlier: {
    minHeight: size.touch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
  },
  group: { backgroundColor: colors.surface, borderRadius: 16, overflow: 'hidden' },
  hair: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: 66 },
  dayRow: {
    flexDirection: 'row',
    gap: 14,
    paddingVertical: 12,
    paddingLeft: space.lg,
    paddingRight: 6,
  },
  date: { width: 36 },
  dow: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  num: { fontFamily: fonts.bodySemiBold, fontSize: 18, color: colors.ink },
  meals: { flex: 1, gap: 6, minWidth: 0 },
  addRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8, minHeight: 28 },
  slotMuted: { width: 52, fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  addText: { fontFamily: fonts.bodySemiBold, fontSize: 16, color: colors.accent },
  note: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  plus: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginTop: -8 },
  plusText: { fontFamily: fonts.body, fontSize: 24, lineHeight: 26, color: colors.accent },
  sectionTitle: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 13,
    color: colors.info,
    paddingTop: space.md,
    paddingHorizontal: space.lg,
  },
  runDay: { paddingVertical: 12, paddingHorizontal: space.lg, gap: 8 },
  runLabel: { fontFamily: fonts.bodySemiBold, fontSize: 12, color: colors.info },
  grid: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.group,
    overflow: 'hidden',
    minHeight: 360,
  },
  column: { flex: 1, minWidth: 0, paddingVertical: 14, paddingHorizontal: 12, gap: 12 },
  columnRule: { borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.separator },
  columnHover: { backgroundColor: colors.wash },
  columnOn: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderWidth: 2,
    borderColor: colors.accent,
    borderRadius: 4,
  },
  colLabel: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  colNum: { fontFamily: fonts.bodySemiBold, fontSize: 20, color: colors.ink },
  colNote: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  eveText: { fontFamily: fonts.bodySemiBold, fontSize: 13, color: colors.accent },
  addMeal: { minHeight: 32, justifyContent: 'center' },
  addMealText: { fontFamily: fonts.bodySemiBold, fontSize: 13, color: colors.accent },
})
