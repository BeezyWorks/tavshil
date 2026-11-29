import { useRouter, type Href } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import React, { useCallback, useMemo, useRef, useState } from 'react'
import { Platform, Pressable, StyleSheet, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import {
  Badge,
  Button,
  Checkbox,
  Empty,
  Loading,
  Pill,
  Screen,
  Text,
  TextField,
  useLayout,
} from '@/components'
import { Icon } from '@/components/Icon'
import { hasTopGear } from '@/features/nav/sections'
import { reminders } from '@/features/siri/reminders'
import { useSiriSettings } from '@/features/siri/settings'
import { useSiriSyncOnFocus } from '@/features/siri/useSiriSync'
import { api } from '@/lib/api/client'
import {
  stale,
  useApiMutation,
  useOptimisticMutation,
  useSections,
  useShopping,
  useToday,
} from '@/lib/api/hooks'
import type { Section, ShoppingLine } from '@/lib/api/types'
import { storage } from '@/lib/storage'
import { SHOP, SIRI } from '@/lib/strings'
import { colors, fontSize, fonts, radius, space } from '@/theme/tokens'

import {
  amountText,
  asksAlways,
  buildSectionView,
  buildView,
  dueText,
  forWhat,
  moveBefore,
  pantrySummary,
  sectionCounts,
  sectionName,
  shopMeals,
  validSections,
  validSelection,
  type ShopGroup,
} from './model'
import { dropIndex, handleWeb, useDragRow } from './useDragRow'

/** A list of ids remembered on this device; none means everything. */
function usePicks(key: string): [string[], (next: string[]) => void] {
  const [sel, setSel] = useState<string[]>(() => {
    try {
      const v = JSON.parse(storage.get(key) ?? '[]')
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
    } catch {
      return []
    }
  })
  const set = useCallback(
    (next: string[]) => {
      setSel(next)
      storage.set(key, next.length ? JSON.stringify(next) : null)
    },
    [key],
  )
  return [sel, set]
}

/** A question shown on a row after it moved: "always?" or "stop putting it there?". */
type Ask = { lineId: string; kind: 'always' | 'forget'; sectionId: string }

export function ShoppingScreen() {
  const router = useRouter()
  const { wide } = useLayout()
  const qc = useQueryClient()
  const today = useToday()
  const all = useShopping()
  const [siri] = useSiriSettings()
  useSiriSyncOnFocus()
  const [storedMeals, setMeals] = usePicks('tavshil.shopping.meals')
  const [storedSections, setSections] = usePicks('tavshil.shopping.sections')
  const sectionsQ = useSections()
  const sections = useMemo(() => sectionsQ.data ?? [], [sectionsQ.data])
  // Until the sections load, remembered picks are trusted so the screen does not flash All.
  const pickedSections = sectionsQ.data ? validSections(storedSections, sections) : storedSections
  const defaultSection = sections.find((s) => s.isDefault)
  const meals = useMemo(() => shopMeals(all.data ?? []), [all.data])
  // Wait for the whole list before trusting a stored pick: until then every meal looks gone.
  const selected = useMemo(
    () => (all.data ? validSelection(storedMeals, meals) : []),
    [all.data, storedMeals, meals],
  )
  const picked = selected.length > 0
  const pick = useShopping(selected)
  const data = picked ? pick.data : all.data
  const counts = useMemo(() => sectionCounts(data ?? []), [data])
  const [name, setName] = useState('')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [ask, setAsk] = useState<Ask | null>(null)
  const flip = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }))

  const check = useOptimisticMutation({
    fn: (a: { id: string; checked: boolean }) => api.setShoppingChecked(a.id, a.checked),
    key: ['shopping'],
    apply: (old: ShoppingLine[], a) =>
      old.map((l) => (l.id === a.id ? { ...l, checked: a.checked } : l)),
    fromResult: (lines) => lines,
    keys: [['shopping']],
  })
  const order = useOptimisticMutation({
    fn: (ids: string[]) => api.setShoppingOrder(ids),
    key: ['shopping'],
    apply: (old: ShoppingLine[], ids) => {
      const at = new Map(ids.map((id, i) => [id, i]))
      return [...old].sort((a, b) => (at.get(a.id) ?? 1e9) - (at.get(b.id) ?? 1e9))
    },
    fromResult: (lines) => lines,
  })
  const add = useOptimisticMutation({
    fn: (a: { name: string; sectionId?: string }) => api.addShoppingLine(a.name, a.sectionId),
    key: ['shopping'],
    apply: (old: ShoppingLine[], a) =>
      old.some((l) => !l.checked && l.name.toLowerCase() === a.name.toLowerCase())
        ? old
        : [
            ...old,
            {
              id: `pending:${a.name}`,
              name: a.name,
              need: '',
              checked: false,
              custom: true,
              meals: [],
              staple: false,
              sectionId: a.sectionId ?? defaultSection?.id,
              sectionAssigned: a.sectionId ? true : undefined,
            },
          ],
    fromResult: (lines) => lines,
  })
  /** The item's section from now on (a rule); undoes a move of the line. */
  const remember = useOptimisticMutation({
    fn: (a: { id: string; sectionId: string | null }) => api.setShoppingSection(a.id, a.sectionId),
    key: ['shopping'],
    apply: (old: ShoppingLine[], a) => {
      const name = old
        .find((l) => l.id === a.id)
        ?.name.trim()
        .toLowerCase()
      // The section belongs to the item: every line with that name goes with it.
      return old.map((l) =>
        l.id === a.id || l.name.trim().toLowerCase() === name
          ? {
              ...l,
              sectionId: a.sectionId ?? defaultSection?.id,
              sectionAssigned: a.sectionId ? true : undefined,
              sectionOnce: undefined,
            }
          : l,
      )
    },
    fromResult: (lines) => lines,
    keys: [['sections']],
  })
  /** This line, this trip only. */
  const move = useOptimisticMutation({
    fn: (a: { id: string; sectionId: string | null }) => api.moveShoppingLine(a.id, a.sectionId),
    key: ['shopping'],
    apply: (old: ShoppingLine[], a) =>
      old.map((l) =>
        l.id === a.id && a.sectionId ? { ...l, sectionId: a.sectionId, sectionOnce: true } : l,
      ),
    fromResult: (lines) => lines,
  })
  const del = useOptimisticMutation({
    fn: (id: string) => api.removeShoppingLine(id),
    key: ['shopping'],
    apply: (old: ShoppingLine[], id) => old.filter((l) => l.id !== id),
    fromResult: (lines) => lines,
  })
  const addSection = useApiMutation((n: string) => api.addSection(n), stale.sections)
  const tick = (id: string, checked: boolean) => {
    // The picked view is cached under its own key; tick it too so it answers at once.
    qc.setQueriesData<ShoppingLine[]>({ queryKey: ['shopping'] }, (old) =>
      old?.map((l) => (l.id === id ? { ...l, checked } : l)),
    )
    check.mutate({ id, checked })
  }
  /** Drop `id` where `target` is in the whole list; the groups are views of that one order. */
  const moveOver = (id: string, target: string) => {
    const ids = moveBefore(
      (all.data ?? []).map((l) => l.id),
      id,
      target,
    )
    if (ids.join() !== (all.data ?? []).map((l) => l.id).join()) order.mutate(ids)
  }
  /**
   * A line dropped in another section (or picked there from its tag): bought there this trip. With
   * no section of its own it asks whether that is where it always goes; dropped in no section, a line
   * with a section of its own asks whether to stop putting it there.
   */
  const moveTo = (line: ShoppingLine, to: string | null) => {
    if (to === (line.sectionId ?? null)) return
    if (to === null) {
      if (line.sectionOnce) move.mutate({ id: line.id, sectionId: null })
      else if (line.sectionAssigned && line.sectionId)
        setAsk({ lineId: line.id, kind: 'forget', sectionId: line.sectionId })
      return
    }
    move.mutate({ id: line.id, sectionId: to })
    setAsk(asksAlways(line, to) ? { lineId: line.id, kind: 'always', sectionId: to } : null)
  }
  const asked = ask ? (data ?? []).find((l) => l.id === ask.lineId) : undefined
  const answer = (yes: boolean) => {
    if (yes && ask)
      remember.mutate({ id: ask.lineId, sectionId: ask.kind === 'always' ? ask.sectionId : null })
    setAsk(null)
  }
  const submit = () => {
    if (!name.trim()) return
    // Typed while looking at one section (not the default), it goes there.
    const only = pickedSections.length === 1 ? pickedSections[0] : undefined
    add.mutate({
      name: name.trim(),
      sectionId: only && only !== defaultSection?.id ? only : undefined,
    })
    setName('')
  }
  const toggleMeal = (id: string) =>
    setMeals(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  const toggleSection = (id: string) =>
    setSections(
      pickedSections.includes(id)
        ? pickedSections.filter((x) => x !== id)
        : [...pickedSections, id],
    )

  const bySection = sections.length > 0
  const view = useMemo(() => buildView(data ?? [], today, picked), [data, today, picked])
  const sview = useMemo(
    () => buildSectionView(data ?? [], sections, pickedSections, today),
    [data, sections, pickedSections, today],
  )
  const shown = bySection
    ? [...sview.loose, ...sview.groups.flatMap((g) => g.lines), ...sview.later, ...sview.pantry]
    : (data ?? []).filter((l) => !l.checked)
  const left = shown.length
  const cartCount = bySection ? sview.cart.length : view.cart.length
  const rowProps = (l: ShoppingLine): RowProps => ({
    line: l,
    picked,
    due: bySection ? dueText(l, today) : undefined,
    onCheck: (c: boolean) => tick(l.id, c),
    onRemove: l.custom ? () => del.mutate(l.id) : undefined,
    section: bySection ? sectionName(l, sections) : undefined,
    sections,
    noneOption: bySection && !defaultSection,
    onChoose: bySection ? (to) => moveTo(l, to) : undefined,
  })
  const fold = (key: string, label: string, lines: ShoppingLine[], hint?: string) =>
    lines.length ? (
      <View style={styles.group}>
        <Fold open={!!open[key]} onPress={() => flip(key)} label={label} hint={hint} />
        {open[key] ? (
          <Lines lines={lines} reorder={false} rowProps={rowProps} onMove={moveOver} />
        ) : null}
      </View>
    ) : null
  const dateGroup = (g: ShopGroup, reorder: boolean) => (
    <View key={g.key} style={styles.section}>
      <Text variant="label" accessibilityRole="header" style={styles.heading}>
        {g.title}
        {g.meals ? ` · ${g.meals}` : ''}
      </Text>
      <Lines lines={g.lines} reorder={reorder} rowProps={rowProps} onMove={moveOver} />
    </View>
  )

  return (
    <View style={styles.flex}>
      <Screen
        title={SHOP.title}
        // Wide web has the top nav's gear, which lists Shopping settings; one gear on screen.
        actions={
          hasTopGear(wide) ? undefined : (
            <Button
              label={SHOP.settings}
              icon="gear"
              iconOnly
              variant="ghost"
              href="/shopping-settings"
            />
          )
        }
      >
        {all.isLoading || !all.data ? (
          <Loading />
        ) : (
          <View style={styles.page}>
            <View style={styles.chips} accessibilityRole="menu">
              {meals.map((m) => (
                <Pill
                  key={m.mealId}
                  label={`${m.name} · ${m.count}`}
                  selected={selected.includes(m.mealId)}
                  onPress={() => toggleMeal(m.mealId)}
                />
              ))}
              {reminders.supported && !siri.enabled ? (
                <Pill
                  label={SIRI.shoppingLink}
                  dashed
                  onPress={() => router.push('/shopping-settings?focus=siri' as Href)}
                />
              ) : null}
            </View>

            {bySection ? (
              <View style={styles.chips} accessibilityRole="menu">
                <Pill
                  label={`${SHOP.all} · ${(data ?? []).filter((l) => !l.checked).length}`}
                  selected={!pickedSections.length}
                  onPress={() => setSections([])}
                />
                {sections.map((s) => (
                  <Pill
                    key={s.id}
                    label={`${s.name} · ${counts.get(s.id) ?? 0}`}
                    selected={pickedSections.includes(s.id)}
                    onPress={() => toggleSection(s.id)}
                  />
                ))}
                <AddChip onAdd={(n) => addSection.mutate(n)} />
              </View>
            ) : (
              <View style={styles.chips}>
                <AddChip label={SHOP.sectionNew} onAdd={(n) => addSection.mutate(n)} />
              </View>
            )}

            {picked && pick.isLoading ? <Loading /> : null}
            {!picked && all.data.length === 0 ? <Empty>{SHOP.empty}</Empty> : null}
            {picked && pick.data && pick.data.length === 0 ? <Empty>{SHOP.nothing}</Empty> : null}
            {data && data.length > 0 ? (
              <Text variant="small">
                {left === 1 ? '1 to buy' : `${left} to buy`}
                {cartCount > 0 ? `, ${cartCount} in the cart` : ''}
              </Text>
            ) : null}

            {bySection ? (
              <>
                {data && data.length > 0 ? (
                  <SectionedLines
                    loose={sview.loose}
                    groups={sview.groups}
                    counts={counts}
                    reorder={!picked}
                    rowProps={rowProps}
                    onReorder={moveOver}
                    onMoveTo={moveTo}
                  />
                ) : null}
                {fold('later', SHOP.later, sview.later, `${sview.later.length} items`)}
                {fold('pantry', SHOP.pantry, sview.pantry, pantrySummary(sview.pantry))}
                {fold('cart', `${SHOP.cart} (${sview.cart.length})`, sview.cart)}
              </>
            ) : (
              <>
                {view.groups.map((g) => dateGroup(g, !picked))}
                {view.mine.length ? (
                  <View style={styles.section}>
                    <Text variant="label" accessibilityRole="header" style={styles.heading}>
                      Added by you
                    </Text>
                    <Lines
                      lines={view.mine}
                      reorder={!picked}
                      rowProps={rowProps}
                      onMove={moveOver}
                    />
                  </View>
                ) : null}
                {fold('pantry', SHOP.pantry, view.pantry, pantrySummary(view.pantry))}
                {view.later
                  ? fold(
                      'later',
                      SHOP.later,
                      view.later.lines,
                      `${view.later.meals} · ${view.later.lines.length} items`,
                    )
                  : null}
                {fold('cart', `${SHOP.cart} (${view.cart.length})`, view.cart)}
              </>
            )}

            <View style={styles.add}>
              <View style={styles.addField}>
                <TextField
                  label={SHOP.add}
                  value={name}
                  onChangeText={setName}
                  placeholder="e.g. Tin foil"
                  onSubmitEditing={submit}
                />
              </View>
              <Button
                label="+ Add"
                disabled={!name.trim()}
                onPress={submit}
                style={styles.addBtn}
              />
            </View>
          </View>
        )}
      </Screen>
      {ask && asked ? (
        <AskBar
          text={(ask.kind === 'always' ? SHOP.always : SHOP.forgetAsk)(
            asked.name.toLowerCase(),
            sections.find((s) => s.id === ask.sectionId)?.name ?? '',
          )}
          no={ask.kind === 'always' ? SHOP.justThisTime : SHOP.cancel}
          yes={ask.kind === 'always' ? SHOP.alwaysYes : SHOP.forgetYes}
          onAnswer={answer}
        />
      ) : null}
    </View>
  )
}

/**
 * The question after a move, pinned above the tab bar so it shows wherever the line went: "Always
 * get milk at Trader Joe's?". Ignoring it keeps the move for this trip.
 */
function AskBar({
  text,
  no,
  yes,
  onAnswer,
}: {
  text: string
  no: string
  yes: string
  onAnswer: (yes: boolean) => void
}) {
  const insets = useSafeAreaInsets()
  // iOS: the native tab bar floats over the page; elsewhere the tabs sit below it.
  const bottom = (Platform.OS === 'ios' ? insets.bottom + 56 : 0) + space.lg
  return (
    <View style={[styles.askWrap, { bottom }]} pointerEvents="box-none">
      <View style={styles.ask} accessibilityLiveRegion="polite" accessibilityRole="alert">
        <Text style={styles.askText}>{text}</Text>
        <View style={styles.askButtons}>
          <Button label={no} variant="ghost" small onPress={() => onAnswer(false)} />
          <Button label={yes} small onPress={() => onAnswer(true)} />
        </View>
      </View>
    </View>
  )
}

/** The "+" at the end of the section chips: becomes a field, Return adds the section. */
function AddChip({ label, onAdd }: { label?: string; onAdd: (name: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState('')
  if (!editing)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={SHOP.sectionAdd}
        onPress={() => setEditing(true)}
        style={[styles.chip, styles.chipDashed]}
      >
        <View style={styles.chipRow}>
          <Icon name="plus" size={16} color={colors.ink} />
          {label ? <Text style={styles.chipText}>{label}</Text> : null}
        </View>
      </Pressable>
    )
  const done = () => {
    if (name.trim()) onAdd(name.trim())
    setName('')
    setEditing(false)
  }
  return (
    <View style={[styles.chip, styles.chipField]}>
      <TextInput
        accessibilityLabel={SHOP.sectionAdd}
        value={name}
        onChangeText={setName}
        placeholder={SHOP.sectionNew}
        placeholderTextColor={colors.muted}
        autoFocus
        onSubmitEditing={done}
        onBlur={done}
        style={styles.chipInput}
      />
    </View>
  )
}

/** A folded row: label, a hint, and a chevron that turns. */
function Fold({
  open,
  onPress,
  label,
  hint,
}: {
  open: boolean
  onPress: () => void
  label: string
  hint?: string
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      style={[styles.fold, open && styles.sep]}
    >
      <Text style={styles.flex}>
        <Text variant="bodyStrong">{label}</Text>
        {hint ? <Text variant="small">{`  ·  ${hint}`}</Text> : null}
      </Text>
      <Text color={colors.muted} style={[styles.chev, open && styles.chevOpen]}>
        {'›'}
      </Text>
    </Pressable>
  )
}

interface RowProps {
  line: ShoppingLine
  picked: boolean
  /** "Today", "Thu 19": shown when the list is by section, not by day. */
  due?: string
  onCheck: (c: boolean) => void
  onRemove?: () => void
  /** The section it is in; absent when it is in none or the household has no sections. */
  section?: string
  sections: Section[]
  /** Offer "no section" in the chooser (no default is set). */
  noneOption: boolean
  /** Put it in another section (this trip); absent with no sections. */
  onChoose?: (sectionId: string | null) => void
}

/** One white group of lines; the handle on each moves it within the group. */
function Lines({
  lines,
  reorder,
  rowProps,
  onMove,
}: {
  lines: ShoppingLine[]
  reorder: boolean
  rowProps: (l: ShoppingLine) => RowProps
  onMove: (id: string, target: string) => void
}) {
  return (
    <View style={styles.group}>
      {lines.map((l, i) => (
        <Line
          key={l.id}
          {...rowProps(l)}
          last={i === lines.length - 1}
          onDrop={
            reorder
              ? (dy, h) => {
                  const to = dropIndex(i, lines.length, dy, h)
                  if (to !== i) onMove(l.id, lines[to].id)
                }
              : undefined
          }
        />
      ))}
    </View>
  )
}

/**
 * The list under section headings, loose lines (in no section) first with no heading. Dragging a
 * line within its section reorders it; dropping it under another heading moves it there.
 */
function SectionedLines({
  loose,
  groups,
  counts,
  reorder,
  rowProps,
  onReorder,
  onMoveTo,
}: {
  loose: ShoppingLine[]
  groups: { section: Section; lines: ShoppingLine[] }[]
  counts: Map<string, number>
  reorder: boolean
  rowProps: (l: ShoppingLine) => RowProps
  onReorder: (id: string, target: string) => void
  onMoveTo: (line: ShoppingLine, to: string | null) => void
}) {
  // Measured when a row is dropped, not from layout: on the web a block that only moves (a line left
  // the one above it) reports no new layout.
  const blocks = useRef(new Map<string, View | null>())
  const rows = useRef(new Map<string, View | null>())
  const parts: { key: string; section: string | null; lines: ShoppingLine[] }[] = [
    ...(loose.length ? [{ key: 'loose', section: null, lines: loose }] : []),
    ...groups.map((g) => ({ key: g.section.id, section: g.section.id, lines: g.lines })),
  ]
  const box = (v: View | null | undefined) =>
    new Promise<{ y: number; h: number } | null>((done) =>
      v ? v.measureInWindow((_x, y, _w, h) => done({ y, h })) : done(null),
    )
  const drop = async (line: ShoppingLine, from: string, pageY: number) => {
    const boxes = await Promise.all(parts.map((p) => box(blocks.current.get(p.key))))
    // The block the finger let go over (above the first: the first; below the last: the last).
    let at = 0
    boxes.forEach((b, i) => {
      if (b && pageY >= b.y) at = i
    })
    const target = parts[at]
    // The line it was let go over, to keep the order.
    const lineBoxes = await Promise.all(target.lines.map((l) => box(rows.current.get(l.id))))
    const over = target.lines.find((l, i) => {
      const b = lineBoxes[i]
      return l.id !== line.id && b && pageY >= b.y && pageY < b.y + b.h
    })
    if (over) onReorder(line.id, over.id)
    if (target.key !== from) onMoveTo(line, target.section)
  }
  return (
    <View style={styles.page}>
      {parts.map((p) => {
        const s = groups.find((g) => g.section.id === p.section)?.section
        return (
          <View
            key={p.key}
            style={styles.section}
            ref={(v) => {
              blocks.current.set(p.key, v)
            }}
          >
            {s ? (
              <Text variant="label" accessibilityRole="header" style={styles.heading}>
                {`${s.name} · ${counts.get(s.id) ?? 0}`}
              </Text>
            ) : null}
            <View style={[styles.group, !p.lines.length && styles.dropZone]}>
              {p.lines.length ? (
                p.lines.map((l, i) => (
                  <View
                    key={l.id}
                    ref={(v) => {
                      rows.current.set(l.id, v)
                    }}
                  >
                    <Line
                      {...rowProps(l)}
                      last={i === p.lines.length - 1}
                      onDrop={reorder ? (_dy, _h, y) => void drop(l, p.key, y) : undefined}
                    />
                  </View>
                ))
              ) : (
                <Text variant="small" style={styles.dropText}>
                  {SHOP.sectionEmpty}
                </Text>
              )}
            </View>
          </View>
        )
      })}
    </View>
  )
}

function Line({
  line,
  picked,
  due,
  last,
  onCheck,
  onDrop,
  onRemove,
  section,
  sections,
  noneOption,
  onChoose,
}: RowProps & {
  last: boolean
  onDrop?: (dy: number, height: number, pageY: number) => void
}) {
  const drag = useDragRow(onDrop)
  const [choosing, setChoosing] = useState(false)
  const dragging = drag.dy !== null
  const why = forWhat(line, picked)
  const amount = amountText(line)
  const choose = (id: string | null) => {
    setChoosing(false)
    onChoose?.(id)
  }
  return (
    <View
      style={[
        styles.row,
        !last && styles.sep,
        dragging && {
          transform: [{ translateY: drag.dy ?? 0 }],
          zIndex: 10,
          backgroundColor: colors.subtle,
        },
      ]}
      onLayout={drag.onLayout}
    >
      <View style={styles.rowTop}>
        <Checkbox label={`Bought ${line.name}`} checked={line.checked} onChange={onCheck} />
        <View style={styles.main}>
          <Text style={[styles.name, line.checked && styles.done]}>
            {line.name}
            {amount ? <Text style={styles.amount}>{`  ·  ${amount}`}</Text> : null}
          </Text>
          {why || due ? (
            <Text variant="small">
              {due ? (
                <Text variant="small" style={styles.due}>
                  {due}
                </Text>
              ) : null}
              {due && why ? '  ·  ' : ''}
              {why}
            </Text>
          ) : null}
          {line.have ? <Text variant="small">{`You have ${line.have} to use up`}</Text> : null}
          {line.note ? <Badge label={line.note} tone="info" style={styles.note} /> : null}
          {onChoose && !choosing ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${SHOP.sectionTitle} for ${line.name}: ${section ?? 'none'}`}
              onPress={() => setChoosing(true)}
              hitSlop={8}
              style={styles.tag}
            >
              <Text
                variant="small"
                color={line.sectionAssigned || line.sectionOnce ? colors.accent : colors.muted}
                style={line.sectionAssigned || line.sectionOnce ? styles.tagOn : undefined}
              >
                {section ? section : `${SHOP.sectionTitle} …`}
                {line.sectionOnce ? `  ·  ${SHOP.sectionThisTrip}` : ''}
              </Text>
            </Pressable>
          ) : null}
          {onChoose && choosing ? (
            <View style={styles.choose} accessibilityRole="radiogroup">
              {sections.map((s) => (
                <Pill
                  key={s.id}
                  label={s.name}
                  selected={line.sectionId === s.id}
                  onPress={() => choose(s.id)}
                />
              ))}
              {noneOption ? (
                <Pill label="None" selected={!line.sectionId} onPress={() => choose(null)} />
              ) : null}
            </View>
          ) : null}
        </View>
        {onRemove ? (
          <Button
            label="Remove"
            accessibilityLabel={`Remove ${line.name}`}
            variant="ghost"
            small
            onPress={onRemove}
          />
        ) : null}
        {onDrop ? (
          <View
            {...drag.handlers}
            accessibilityRole="button"
            accessibilityLabel={`Drag to reorder ${line.name}`}
            style={styles.handle}
          >
            <Icon name="grip" size={18} color={colors.muted} />
          </View>
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { gap: space.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipDashed: { borderStyle: 'dashed' },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  chipText: { fontFamily: fonts.bodyMedium, fontSize: fontSize.sm, color: colors.ink },
  chipField: { minWidth: 140, alignItems: 'stretch', borderColor: colors.accent },
  chipInput: {
    fontFamily: fonts.bodyMedium,
    fontSize: fontSize.sm,
    color: colors.ink,
    paddingVertical: space.sm,
  },
  section: { gap: space.sm },
  heading: { paddingHorizontal: space.xs },
  group: { backgroundColor: colors.surface, borderRadius: radius.card, overflow: 'hidden' },
  dropZone: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.line,
    backgroundColor: 'transparent',
  },
  dropText: { paddingHorizontal: space.lg, paddingVertical: space.md },
  sep: { borderBottomWidth: 1, borderBottomColor: colors.separator },
  fold: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    minHeight: 48,
  },
  chev: { fontSize: fontSize.xl },
  chevOpen: { transform: [{ rotate: '90deg' }] },
  row: {
    paddingLeft: space.lg,
    paddingRight: space.sm,
    paddingVertical: space.xs,
    backgroundColor: colors.surface,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  main: { flex: 1, gap: 2, paddingVertical: space.xs },
  name: {
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSize.md,
    lineHeight: 21,
    color: colors.ink,
  },
  amount: { fontFamily: fonts.body, color: colors.muted },
  due: { fontFamily: fonts.bodySemiBold },
  done: { textDecorationLine: 'line-through', color: colors.muted },
  note: { marginTop: 2 },
  tag: { alignSelf: 'flex-start', paddingVertical: 2 },
  tagOn: { fontFamily: fonts.bodySemiBold },
  choose: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, paddingTop: space.xs },
  askWrap: { position: 'absolute', left: space.lg, right: space.lg, alignItems: 'center' },
  ask: {
    width: '100%',
    maxWidth: 560,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    paddingLeft: space.lg,
    paddingRight: space.sm,
    paddingVertical: space.sm,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    shadowColor: colors.shadow,
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  askText: { flexShrink: 1, fontFamily: fonts.bodySemiBold, color: colors.ink },
  askButtons: { flexDirection: 'row', gap: space.xs, marginLeft: 'auto' },
  handle: { paddingHorizontal: space.sm, paddingVertical: space.sm, ...handleWeb },
  add: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-end', flexWrap: 'wrap' },
  addField: { flex: 1, minWidth: 200 },
  addBtn: { alignSelf: 'flex-end' },
})
