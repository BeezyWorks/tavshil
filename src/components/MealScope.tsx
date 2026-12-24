import React, { useMemo, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'

import {
  mealLabel,
  mealPresets,
  mealsByDay,
  sameIds,
  scopeLabel,
  type ScopeMeal,
} from '@/lib/mealScope'
import { PLAN } from '@/lib/strings'
import { colors, fontSize, fonts, radius, space } from '@/theme/tokens'

import { Checkbox } from './Checkbox'
import { Pill } from './Pill'
import { Text } from './Text'
import { StatusBarCover, useWindowFrame } from './WindowFrame'

/** A meal in the filter, with the line under its name (what is left to buy, how far along the prep is). */
export interface ScopeItem extends ScopeMeal {
  detail?: string
}

/**
 * "Shopping for [Everything ▾]": narrows a list to some meals. One button says what the list is for;
 * it opens a sheet with quick picks (Today, This Shabbat) and every meal under its day, where a day's
 * heading ticks the whole day. Used by Shopping and To do so the two filter the same way.
 */
export function MealScope({
  label,
  title,
  hint,
  meals,
  selected,
  onChange,
  today,
  children,
}: {
  /** In front of the button: "Shopping for". */
  label: string
  /** The sheet's heading. */
  title: string
  hint?: string
  meals: ScopeItem[]
  selected: string[]
  onChange: (ids: string[]) => void
  today?: string
  /** More in the same row, after the button. */
  children?: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  // Not the safe-area hook: this opens as its own window, where the nav bar is not already dealt with.
  const { insets } = useWindowFrame()
  const presets = useMemo(() => mealPresets(meals, today), [meals, today])
  const picked = selected.length > 0
  const text = scopeLabel(selected, meals, presets)
  const toggle = (id: string) =>
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  const toggleDay = (day: ScopeItem[]) => {
    const ids = day.map((m) => m.mealId)
    onChange(
      ids.every((id) => selected.includes(id))
        ? selected.filter((id) => !ids.includes(id))
        : [...new Set([...selected, ...ids])],
    )
  }
  return (
    <>
      <View style={styles.scope}>
        <Text variant="label">{label}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${text}`}
          onPress={() => setOpen(true)}
          style={[styles.btn, picked && styles.btnOn]}
        >
          <Text numberOfLines={1} style={[styles.btnText, picked && { color: colors.onAccent }]}>
            {text}
          </Text>
          <Text style={[styles.caret, picked && { color: colors.onAccent }]}>{'▾'}</Text>
        </Pressable>
        {children}
      </View>
      {open ? (
        <Modal
          visible
          animationType="slide"
          presentationStyle="fullScreen"
          onRequestClose={() => setOpen(false)}
          supportedOrientations={['portrait', 'landscape']}
        >
          <View style={[styles.full, { paddingLeft: insets.left, paddingRight: insets.right }]}>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={[
                styles.fullBody,
                { paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.xxl },
              ]}
            >
              <View style={styles.fullInner}>
                <View style={styles.fullHead}>
                  <View style={styles.flex}>
                    <Text accessibilityRole="header" style={styles.fullTitle}>
                      {title}
                    </Text>
                    {hint ? <Text color={colors.muted}>{hint}</Text> : null}
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={PLAN.close}
                    onPress={() => setOpen(false)}
                    hitSlop={8}
                    style={styles.x}
                  >
                    <Text style={styles.xText}>{'✕'}</Text>
                  </Pressable>
                </View>
                <Text variant="label">Quick picks</Text>
                <View style={styles.chips} accessibilityRole="menu">
                  <Pill label="Everything" selected={!picked} onPress={() => onChange([])} />
                  {presets.map((p) => (
                    <Pill
                      key={p.key}
                      label={p.label}
                      selected={sameIds(p.mealIds, selected)}
                      onPress={() => onChange(p.mealIds)}
                    />
                  ))}
                </View>
                {mealsByDay(meals).map((d) => {
                  const all = d.meals.every((m) => selected.includes(m.mealId))
                  return (
                    <View key={d.date ?? 'none'} style={styles.day}>
                      {d.meals.length > 1 ? (
                        // A day with one meal has nothing to select all of; the meal's own row does it.
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`${all ? 'Clear' : 'Select'} ${d.title}`}
                          onPress={() => toggleDay(d.meals)}
                          style={styles.dayHead}
                        >
                          <Text variant="label" style={styles.flex}>
                            {d.title}
                          </Text>
                          <Text variant="small" color={colors.accent}>
                            {all ? 'Clear' : 'All'}
                          </Text>
                        </Pressable>
                      ) : (
                        <View style={styles.dayHead}>
                          <Text variant="label" accessibilityRole="header" style={styles.flex}>
                            {d.title}
                          </Text>
                        </View>
                      )}
                      <View style={styles.group}>
                        {d.meals.map((m, i) => (
                          <View
                            key={m.mealId}
                            style={[styles.row, i < d.meals.length - 1 && styles.sep]}
                          >
                            <Checkbox
                              label={mealLabel(m)}
                              checked={selected.includes(m.mealId)}
                              onChange={() => toggle(m.mealId)}
                            />
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`${selected.includes(m.mealId) ? 'Clear' : 'Select'} ${mealLabel(m)}`}
                              onPress={() => toggle(m.mealId)}
                              style={styles.main}
                            >
                              <Text style={styles.name}>{m.name}</Text>
                              {m.detail ? <Text variant="small">{m.detail}</Text> : null}
                            </Pressable>
                          </View>
                        ))}
                      </View>
                    </View>
                  )
                })}
              </View>
            </ScrollView>
            <StatusBarCover />
          </View>
        </Modal>
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scope: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  btn: {
    minHeight: 44,
    maxWidth: '100%',
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  btnOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  btnText: {
    flexShrink: 1,
    fontFamily: fonts.bodySemiBold,
    fontSize: fontSize.sm,
    color: colors.ink,
  },
  caret: { fontSize: fontSize.sm, color: colors.muted },
  full: { flex: 1, backgroundColor: colors.ground },
  fullBody: { paddingHorizontal: space.lg },
  fullInner: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: space.lg },
  fullHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  fullTitle: { fontFamily: fonts.display, fontSize: 26, lineHeight: 31, color: colors.ink },
  x: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.wash,
    alignItems: 'center',
    justifyContent: 'center',
  },
  xText: { fontSize: 16, color: colors.muted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  day: { gap: space.sm },
  dayHead: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.xs,
    minHeight: 36,
  },
  group: { backgroundColor: colors.surface, borderRadius: radius.card, overflow: 'hidden' },
  sep: { borderBottomWidth: 1, borderBottomColor: colors.separator },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingLeft: space.lg,
    paddingRight: space.md,
    paddingVertical: space.xs,
  },
  main: { flex: 1, gap: 2, paddingVertical: space.sm },
  name: { fontFamily: fonts.bodySemiBold, fontSize: fontSize.md, color: colors.ink },
})
