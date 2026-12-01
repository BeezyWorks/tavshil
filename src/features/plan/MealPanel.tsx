import { type Href } from 'expo-router'
import { useTabRouter } from '@/lib/tabRoute'
import React, { useEffect, useRef, useState } from 'react'
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'

import { RecipePicker, Text, useLayout, useSearchStage, useSheetDismiss } from '@/components'
import { Icon } from '@/components/Icon'
import {
  useAddMealDish,
  useCreatePlanMeal,
  useDeletePlanMeal,
  useHostedMeal,
  usePrep,
  useRecipes,
  useRemoveMealDish,
  useShopping,
} from '@/lib/api/hooks'
import type {
  DaySlot,
  Id,
  ISODate,
  MealCard,
  MealDish,
  MealRecipeHit,
  PrepTask,
} from '@/lib/api/types'
import { addDays, clock12, weekdayName } from '@/lib/dates'
import { PICKABLE_SLOTS, SLOT_LABEL } from '@/lib/plan'
import { COURSE_LABEL, KIND_LABEL, PLAN } from '@/lib/strings'
import { colors, fonts, radius, space } from '@/theme/tokens'

import { buyLine, cookedLately, dayLabel, lastMade, mealShopping, slotName } from './model'
import { DayActions } from './DayActions'
import { recipeHref, usePlanCtx, type Selection } from './PlanContext'
import { Sheet } from '@/components/Sheet'
import { ProblemLine } from './Slots'
import { TaskItem } from './TaskItem'
import { dayShort, mergeDays } from '../prep/model'

/** `Tomorrow · 7:00 pm · Us · 4`: where the meal sits and who eats. */
function subtitle(sel: Selection, today: string): string {
  const m = sel.meal
  const when =
    sel.date === today
      ? 'Today'
      : sel.date === addDays(today, 1)
        ? 'Tomorrow'
        : weekdayName(sel.date)
  const time = m?.timeText ? clock12(m.timeText).toLowerCase() : ''
  const people = m?.headcount.total ? `${m.hosted ? '' : 'Us · '}${m.headcount.total}` : ''
  return [when, time, people].filter(Boolean).join(' · ')
}

function heading(sel: Selection, today: string): { title: string; sub?: string } {
  const slot = sel.meal ? slotName(sel.meal) : SLOT_LABEL[sel.slot]
  return {
    title: `${slot}, ${dayLabel(sel.date)}`,
    sub: sel.meal ? subtitle(sel, today) : undefined,
  }
}

/** Phone: a full-screen modal over the plan, an X at the top right. */
export function MealSheet({ sel }: { sel: Selection }) {
  const { close, today } = usePlanCtx()
  const { phone } = useLayout()
  const h = heading(sel, today)
  return (
    <Sheet title={h.title} subtitle={h.sub} onClose={close} fullScreen={phone}>
      <PanelBody sel={sel} />
    </Sheet>
  )
}

/** Wide: a panel beside the week (the week stays visible). */
export function MealSide({ sel }: { sel: Selection }) {
  const { close, today } = usePlanCtx()
  const h = heading(sel, today)
  return (
    <SidePanel title={h.title} sub={h.sub} action={<CloseButton onPress={close} />}>
      <PanelBody sel={sel} />
    </SidePanel>
  )
}

/** The wide panel beside the week: a title, a line under it, an action at the top right, a scrolling body. */
export function SidePanel({
  title,
  sub,
  action,
  children,
}: {
  title: string
  sub?: string
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <View style={styles.side} accessibilityLabel={title}>
      <View style={styles.sideHead}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text accessibilityRole="header" style={styles.sideTitle}>
            {title}
          </Text>
          {sub ? <Text style={styles.sub}>{sub}</Text> : null}
        </View>
        {action}
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </View>
  )
}

export function CloseButton({ onPress, label }: { onPress: () => void; label?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? PLAN.close}
      onPress={onPress}
      style={styles.x}
    >
      <Text style={{ fontSize: 16, color: colors.muted }}>{'✕'}</Text>
    </Pressable>
  )
}

/** Closes the panel: a sheet slides away first, the panel beside the week just goes. */
function useClosePanel(): () => void {
  const { close } = usePlanCtx()
  return useSheetDismiss() ?? close
}

function PanelBody({ sel }: { sel: Selection }) {
  if (!sel.meal) return <EmptySlot sel={sel} />
  return <MealView meal={sel.meal} />
}

/** The meal's dishes, from the freshest source: the loaded meal once there is one, else the card. */
function useDishes(meal: MealCard): MealDish[] {
  const hm = useHostedMeal(meal.id ?? undefined)
  if (hm.data)
    return hm.data.menu.flatMap((c) =>
      c.items.map((i) => ({
        itemId: i.itemId,
        title: i.title,
        course: i.course,
        recipeId: i.recipeId,
        versionId: i.versionId,
      })),
    )
  return meal.dishes ?? []
}

/** A prep task and the day it is done on. */
type DatedTask = { task: PrepTask; date: ISODate }

/** The meal's tasks, each under its dish where it has one; the rest (the blech, the eruv) are left over. */
function tasksByDish(dishes: MealDish[], tasks: DatedTask[]) {
  const byDish = new Map<string, DatedTask[]>()
  const rest: DatedTask[] = []
  for (const t of tasks) {
    const d =
      dishes.find((x) => t.task.itemId && x.itemId === t.task.itemId) ??
      dishes.find((x) => t.task.recipeId && x.recipeId === t.task.recipeId)
    if (d) byDish.set(d.itemId, [...(byDish.get(d.itemId) ?? []), t])
    else rest.push(t)
  }
  return { byDish, rest }
}

/** The day before a task's time, when it is not the meal's own day ("Thu 19"). */
const otherDay = (t: DatedTask, meal: MealCard) =>
  t.date !== meal.date ? dayShort(t.date) : undefined

/** A dish: its name (the link to its recipe), a remove button, and under it its prep steps to tick off. */
function DishRow({
  dish,
  meal,
  tasks = [],
  onRemove,
  still,
}: {
  dish: MealDish
  meal: MealCard
  tasks?: DatedTask[]
  /** Leave out when the meal cannot be edited. */
  onRemove?: () => void
  /** Takes the place of the row shown while it was being added, so it must not fade in again. */
  still?: boolean
}) {
  const router = useTabRouter()
  const close = useClosePanel()
  const sub = [
    dish.course ? (COURSE_LABEL[dish.course] ?? dish.course) : '',
    dish.recipeId ? '' : PLAN.noRecipe,
  ]
    .filter(Boolean)
    .join(' · ')
  const body = (
    <>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.dishTitle}>{dish.title}</Text>
        {sub ? <Text style={styles.dishSub}>{sub}</Text> : null}
      </View>
      {dish.recipeId ? <Text style={styles.chevron}>{'›'}</Text> : null}
    </>
  )
  const head = !dish.recipeId ? (
    <View style={[styles.dishMain, styles.dishPlain]}>{body}</View>
  ) : (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`Open recipe: ${dish.title}`}
      onPress={() => {
        close()
        router.push(recipeHref(dish.recipeId!, meal) as Href)
      }}
      style={styles.dishMain}
    >
      {body}
    </Pressable>
  )
  return (
    <Animated.View
      layout={LinearTransition.duration(220)}
      entering={still ? undefined : FadeIn.duration(220)}
      exiting={FadeOut.duration(160)}
      style={styles.dishGroup}
    >
      <View style={styles.dishLine}>
        {head}
        {onRemove ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${dish.title}`}
            onPress={onRemove}
            style={styles.trash}
          >
            <Icon name="trash" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      {tasks.length ? (
        <View style={styles.dishTasks}>
          {tasks.map((t) => (
            <TaskItem key={t.task.id} task={t.task} inDish day={otherDay(t, meal)} />
          ))}
        </View>
      ) : null}
    </Animated.View>
  )
}

/** Shown on a meal that has passed, in place of the edit controls. */
function PastNote() {
  return (
    <View style={styles.pastNote} accessibilityRole="alert">
      <Text style={styles.pastTitle}>{PLAN.pastTitle}</Text>
      <Text style={styles.dishSub}>{PLAN.pastNote}</Text>
    </View>
  )
}

/** A dish just picked, shown in the list until the server's own row for it arrives. */
interface Pending {
  key: string
  title: string
  versionId?: Id
  /** The dishes there were when it was picked. */
  before: string[]
}

const arrived = (p: Pending, d: MealDish) =>
  !p.before.includes(d.itemId) && (p.versionId ? d.versionId === p.versionId : d.title === p.title)

/**
 * The meal: its dishes (each removable), a way to add one, then prep, shopping and "Remove this meal". On a phone the
 * search for a dish takes over the sheet (`SearchStage`); beside the week it opens in place.
 */
function MealView({ meal }: { meal: MealCard }) {
  const router = useTabRouter()
  const { today } = usePlanCtx()
  const close = useClosePanel()
  const all = useDishes(meal)
  const add = useAddMealDish()
  const removeDish = useRemoveMealDish()
  // A removed dish leaves at once and a picked one shows at once: the requests follow behind.
  const [gone, setGone] = useState<string[]>([])
  const [pending, setPending] = useState<Pending[]>([])
  const dishes = all.filter((d) => !gone.includes(d.itemId))
  const waiting = pending.filter((p) => !all.some((d) => arrived(p, d)))
  useEffect(() => {
    if (waiting.length < pending.length) setPending(waiting)
  }, [waiting, pending])
  const slot = slotName(meal).toLowerCase()
  const prep = usePrep()
  const shopping = useShopping()
  const del = useDeletePlanMeal()
  const [error, setError] = useState('')
  const tasks = mergeDays(prep.data ?? []).flatMap((d) =>
    d.tasks.filter((t) => t.mealId === meal.id).map((task) => ({ task, date: d.date })),
  )
  const { byDish, rest } = tasksByDish(dishes, tasks)
  const buy = meal.id ? mealShopping(shopping.data, meal.id) : { items: [], buyBy: null }
  const past = meal.date < today
  const editable = !past && !!meal.id

  const addDish = async (title: string, dish: { versionId?: Id; description?: string }) => {
    setError('')
    const key = `${Date.now()}`
    setPending((ps) => [
      ...ps,
      { key, title, versionId: dish.versionId, before: all.map((d) => d.itemId) },
    ])
    try {
      await add.mutateAsync({ mealId: meal.id as Id, dish: { course: 'main', ...dish } })
    } catch (e) {
      setPending((ps) => ps.filter((p) => p.key !== key))
      setError((e as Error).message)
    }
  }
  const remove = async (itemId: string) => {
    setError('')
    setGone((g) => [...g, itemId])
    try {
      await removeDish.mutateAsync({ mealId: meal.id as Id, itemId })
    } catch (e) {
      setGone((g) => g.filter((x) => x !== itemId))
      setError((e as Error).message)
    }
  }

  return (
    <View>
      {past ? <PastNote /> : null}
      <View style={[styles.list, { paddingBottom: space.lg }]}>
        {dishes.map((d) => (
          <DishRow
            key={d.itemId}
            dish={d}
            meal={meal}
            tasks={byDish.get(d.itemId)}
            still={pending.some((p) => arrived(p, d))}
            onRemove={editable ? () => void remove(d.itemId) : undefined}
          />
        ))}
        {waiting.map((p) => (
          <View
            key={p.key}
            style={[styles.dish, { opacity: 0.6 }]}
            accessibilityState={{ busy: true }}
          >
            <Text style={[styles.dishTitle, { flex: 1 }]}>{p.title}</Text>
          </View>
        ))}
        {!dishes.length && past ? <Text style={styles.dishSub}>{PLAN.noDishes}</Text> : null}
      </View>
      {/* Moves with the rows above as they come and go, at their pace. */}
      <Animated.View layout={LinearTransition.duration(220)}>
        {editable ? <AddDish mealId={meal.id as Id} onAdd={addDish} /> : null}
        <View style={[styles.view, { paddingTop: space.lg }]}>
          {error ? (
            <Text color={colors.danger} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          <ProblemLine allergies={meal.problems.allergies} gaps={meal.problems.gaps} />
          {rest.length ? (
            <Section title={PLAN.alsoPrep}>
              {rest.map((t) => (
                <TaskItem key={t.task.id} task={t.task} inDish day={otherDay(t, meal)} />
              ))}
            </Section>
          ) : null}
          {buy.items.length ? (
            <Section
              title={PLAN.toBuy}
              link={{
                label: `${PLAN.list} ›`,
                onPress: () => {
                  close()
                  router.push({ pathname: '/shopping', params: { meal: meal.id } } as Href)
                },
              }}
            >
              <Text style={styles.buy}>{buyLine(buy.items)}</Text>
            </Section>
          ) : null}
          {editable ? (
            <Pressable
              accessibilityRole="button"
              onPress={async () => {
                setError('')
                try {
                  await del.mutateAsync(meal.id as Id)
                  close()
                } catch (e) {
                  setError((e as Error).message)
                }
              }}
              style={styles.change}
            >
              <Text style={[styles.link, { color: colors.danger }]}>{PLAN.removeMeal(slot)}</Text>
            </Pressable>
          ) : null}
        </View>
      </Animated.View>
    </View>
  )
}

export function Section({
  title,
  link,
  children,
}: {
  title: string
  link?: { label: string; onPress: () => void }
  children: React.ReactNode
}) {
  return (
    <View style={styles.section}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
        <Text style={styles.sectionTitle} accessibilityRole="header">
          {title.toUpperCase()}
        </Text>
        {link ? (
          <Pressable accessibilityRole="link" onPress={link.onPress} hitSlop={8}>
            <Text style={[styles.link, { fontSize: 14 }]}>{link.label}</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  )
}

/** The dashed "+ Add a dish" tile. */
export function AddTile({
  onPress,
  label = PLAN.addDish,
}: {
  onPress: () => void
  label?: string
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.dish, styles.addTile]}>
      <Icon name="plus" size={20} color={colors.accent} />
      <Text style={[styles.dishTitle, { color: colors.accent }]}>{label}</Text>
    </Pressable>
  )
}

/** A tile under the dishes: "+ Add a dish". It opens the recipe search, and picking adds the dish straight away. */
function AddDish({
  mealId,
  onAdd,
}: {
  mealId: Id
  onAdd: (title: string, dish: { versionId?: Id; description?: string }) => void
}) {
  const stage = useSearchStage()
  const anchor = useRef<View>(null)
  const [open, setOpen] = useState(false)
  const search = {
    mealId,
    placeholder: PLAN.addDishPlaceholder,
    onPick: (hit: MealRecipeHit) => onAdd(hit.title, { versionId: hit.versionId }),
    onAddWithoutRecipe: (t: string) => onAdd(t, { description: t }),
  }
  if (open && !stage)
    return (
      <RecipePicker
        {...search}
        showListWhenEmpty={false}
        onPick={(hit) => {
          setOpen(false)
          search.onPick(hit)
        }}
        onAddWithoutRecipe={(t) => {
          setOpen(false)
          search.onAddWithoutRecipe(t)
        }}
        onClose={() => setOpen(false)}
      />
    )
  return (
    <View ref={anchor} collapsable={false}>
      <AddTile onPress={() => (stage ? stage({ ...search, anchor }) : setOpen(true))} />
    </View>
  )
}

function EmptySlot({ sel }: { sel: Selection }) {
  const close = useClosePanel()
  return <AddToDay date={sel.date} slot={sel.slot} onDone={close} />
}

/**
 * Add a dish to a day: which meal (the day's dinner unless another is picked), recipes cooked lately (one tap adds),
 * and a search that starts unfocused. A meal the day already has gets the dish; otherwise the meal is made with it.
 */
export function AddToDay({
  date,
  slot: start = 'dinner',
  meals = [],
  slots = PICKABLE_SLOTS,
  onDone,
}: {
  date: ISODate
  slot?: DaySlot
  /** The day's own meals (not hosted ones), to add to rather than make another. */
  meals?: MealCard[]
  slots?: DaySlot[]
  onDone: () => void
}) {
  const { today } = usePlanCtx()
  const [slot, setSlot] = useState<DaySlot>(slots.includes(start) ? start : slots[0])
  const [error, setError] = useState('')
  const [host, setHost] = useState(false)
  const recipes = useRecipes('', {})
  const create = useCreatePlanMeal()
  const add = useAddMealDish()
  const stage = useSearchStage()
  const anchor = useRef<View>(null)
  // One dish at a time: a second tap while the first is being saved would make a second meal.
  const busy = useRef(false)
  const [saving, setSaving] = useState(false)
  const lately = cookedLately(
    (recipes.data ?? []).filter((r) => r.course === 'main'),
    5,
  )
  const have = meals.find((m) => m.slot === slot && m.id && !m.hosted)
  const addDish = async (dish: { versionId?: Id; description?: string }) => {
    if (busy.current) return
    busy.current = true
    setSaving(true)
    setError('')
    try {
      const mealId = (have?.id ?? (await create.mutateAsync({ date, slot })).id) as Id
      await add.mutateAsync({ mealId, dish: { course: 'main', ...dish } })
      onDone()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      busy.current = false
      setSaving(false)
    }
  }
  const search = {
    mealId: have?.id ?? undefined,
    placeholder: PLAN.addDishPlaceholder,
    onPick: (hit: MealRecipeHit) => void addDish({ versionId: hit.versionId }),
    onAddWithoutRecipe: (t: string) => void addDish({ description: t }),
  }
  return (
    <>
      <View style={styles.pills}>
        {slots.map((s) => (
          <Pressable
            key={s}
            accessibilityRole="button"
            accessibilityState={{ selected: s === slot }}
            onPress={() => setSlot(s)}
            style={[styles.pill, s === slot && styles.pillOn]}
          >
            <Text style={[styles.pillText, s === slot && { color: colors.onAccent }]}>
              {SLOT_LABEL[s]}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.dishSub}>
        {have
          ? PLAN.addsTo(slotName(have).toLowerCase(), have.dishes?.length ?? 0)
          : PLAN.makesNew(SLOT_LABEL[slot].toLowerCase())}
      </Text>
      {lately.length ? (
        <View style={{ gap: 8 }}>
          <Text style={styles.fieldLabel}>{PLAN.cookedLately}</Text>
          {lately.map((r) => (
            <Pressable
              key={r.id}
              accessibilityRole="button"
              accessibilityLabel={`Add ${r.title}`}
              disabled={saving}
              onPress={() => addDish({ versionId: r.defaultVersionId })}
              style={[styles.dish, styles.dishChange, saving && { opacity: 0.6 }]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.dishTitle}>{r.title}</Text>
                <Text style={styles.dishSub}>
                  {[r.kinds[0] ? KIND_LABEL[r.kinds[0]] : '', lastMade(r.lastServed, today)]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
              <Icon name="plus" size={20} color={colors.accent} />
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={{ gap: 6 }}>
        <Text style={styles.fieldLabel}>{PLAN.somethingElse}</Text>
        {stage ? (
          <View ref={anchor} collapsable={false}>
            <Pressable
              accessibilityRole="search"
              accessibilityLabel={PLAN.addDishPlaceholder}
              disabled={saving}
              onPress={() => stage({ ...search, anchor })}
              style={styles.search}
            >
              <Text color={colors.muted}>{'⌕'}</Text>
              <Text color={colors.muted}>{PLAN.addDishPlaceholder}</Text>
            </Pressable>
          </View>
        ) : (
          <RecipePicker {...search} showListWhenEmpty={false} autoFocus={false} />
        )}
      </View>
      {error ? (
        <Text color={colors.danger} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <Pressable accessibilityRole="button" onPress={() => setHost(true)} style={styles.change}>
        <Text style={styles.link}>{PLAN.hostAMeal}</Text>
      </Pressable>
      {host ? (
        <DayActions
          date={date}
          onClose={() => {
            setHost(false)
            onDone()
          }}
        />
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  side: {
    width: 400,
    flexShrink: 0,
    backgroundColor: colors.surface,
    borderRadius: radius.group,
    padding: space.xl,
    gap: space.lg,
    alignSelf: 'flex-start',
    maxHeight: '100%',
  },
  sideHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  sideTitle: { fontFamily: fonts.display, fontSize: 24, lineHeight: 29, color: colors.ink },
  sub: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
  body: { gap: space.lg },
  x: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.wash,
    alignItems: 'center',
    justifyContent: 'center',
  },
  done: { minHeight: 36, paddingHorizontal: 4, justifyContent: 'center' },
  link: { fontFamily: fonts.bodySemiBold, fontSize: 15, color: colors.accent },
  list: { gap: 8 },
  view: { gap: space.lg },
  pastNote: {
    marginBottom: space.lg,
    gap: 2,
    padding: space.md,
    borderRadius: radius.tile,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.wash,
  },
  pastTitle: { fontFamily: fonts.bodySemiBold, fontSize: 14, color: colors.ink },
  dishLine: { flexDirection: 'row', alignItems: 'center' },
  dishMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    minHeight: 52,
  },
  dish: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.subtle,
    borderRadius: radius.tile,
    paddingVertical: 12,
    paddingHorizontal: 14,
    minHeight: 52,
  },
  dishGroup: { backgroundColor: colors.subtle, borderRadius: radius.tile, overflow: 'hidden' },
  dishTasks: {
    paddingLeft: 14,
    paddingRight: 10,
    paddingBottom: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  dishPlain: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  dishChange: { paddingVertical: 4, paddingRight: 4 },
  dishTitle: { fontFamily: fonts.bodySemiBold, fontSize: 16, color: colors.ink },
  dishSub: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  chevron: { fontSize: 22, color: colors.muted },
  trash: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  section: {
    gap: 8,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  sectionTitle: {
    flex: 1,
    fontFamily: fonts.bodySemiBold,
    fontSize: 12,
    letterSpacing: 0.6,
    color: colors.muted,
  },
  buy: { fontFamily: fonts.body, fontSize: 14, color: colors.ink },
  change: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  fieldLabel: { fontFamily: fonts.bodySemiBold, fontSize: 13, color: colors.muted },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.pill,
    paddingHorizontal: space.lg,
    minHeight: 48,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
  },
  doneBtn: {
    backgroundColor: colors.accent,
    borderRadius: radius.input,
    paddingHorizontal: 20,
    minHeight: 44,
    justifyContent: 'center',
  },
  doneBtnText: { fontFamily: fonts.bodySemiBold, fontSize: 15, color: colors.onAccent },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.subtle,
    justifyContent: 'center',
  },
  pillOn: { backgroundColor: colors.accent },
  addTile: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.line,
    gap: 10,
  },
  pillText: { fontFamily: fonts.bodyMedium, fontSize: 14, color: colors.ink },
})
