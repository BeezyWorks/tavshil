import { useLocalSearchParams } from 'expo-router'
import React, { useEffect, useRef, useState } from 'react'
import { Animated, Pressable, ScrollView, StyleSheet, View } from 'react-native'

import { Button, Card, Loading, Screen, SectionHeader, Text, TextField } from '@/components'
import { Icon } from '@/components/Icon'
import { SiriCard } from '@/features/siri/SiriCard'
import { api } from '@/lib/api/client'
import { stale, useApiMutation, useSections } from '@/lib/api/hooks'
import type { Section } from '@/lib/api/types'
import { NAV, SHOP } from '@/lib/strings'
import { colors, radius, space } from '@/theme/tokens'

import { moveBefore } from './model'
import { handleWeb, useDragRow } from './useDragRow'
import { useReorder } from './useReorder'

/** Sections and Siri, behind the gear on the shopping list. `?focus=siri` scrolls to Siri. */
export function ShoppingSettingsScreen() {
  const { focus } = useLocalSearchParams<{ focus?: string }>()
  const scroll = useRef<ScrollView>(null)
  const sectionsQ = useSections()
  const [siriY, setSiriY] = useState<number | null>(null)
  const scrolled = useRef(false)

  // Once the sections above it have their height, bring Siri into view.
  useEffect(() => {
    if (focus !== 'siri' || scrolled.current || siriY === null || !sectionsQ.data) return
    scrolled.current = true
    const t = setTimeout(() => scroll.current?.scrollTo({ y: siriY, animated: true }), 50)
    return () => clearTimeout(t)
  }, [focus, siriY, sectionsQ.data])

  return (
    <Screen
      title={SHOP.settings}
      subtitle={SHOP.settingsSubtitle}
      back={{ label: NAV.shopping.label, href: NAV.shopping.href }}
      scrollRef={scroll}
    >
      {sectionsQ.data ? <SectionsCard sections={sectionsQ.data} /> : <Loading />}
      <View onLayout={(e) => setSiriY(e.nativeEvent.layout.y)}>
        <SiriCard />
      </View>
    </Screen>
  )
}

function SectionsCard({ sections }: { sections: Section[] }) {
  const [name, setName] = useState('')
  const [order, setOrder] = useState<string[] | null>(null)
  const addSection = useApiMutation((n: string) => api.addSection(n), stale.sections)
  const reorder = useApiMutation((ids: string[]) => api.reorderSections(ids), stale.sections)
  // Hold the dropped order until the server's comes back, so the row does not jump back.
  useEffect(() => setOrder(null), [sections])
  const byId = new Map(sections.map((s) => [s.id, s]))
  const shown = (order ?? sections.map((s) => s.id))
    .map((id) => byId.get(id))
    .filter((s): s is Section => !!s)
  const submit = () => {
    if (!name.trim()) return
    addSection.mutate(name.trim())
    setName('')
  }
  const shownIds = shown.map((s) => s.id)
  const re = useReorder([{ block: '', ids: shownIds }])
  const move = (id: string) => {
    const target = re.target()
    if (!target || target === id) return re.cancel()
    const ids = moveBefore(shownIds, id, target)
    re.drop()
    setOrder(ids)
    reorder.mutate(ids)
  }
  return (
    <Card>
      <SectionHeader title={SHOP.sections} hint={SHOP.sectionsHint} />
      {shown.length ? (
        <View style={styles.group}>
          {shown.map((s, i) => (
            <View
              key={s.id}
              collapsable={false}
              style={re.held === s.id ? styles.lifted : undefined}
              ref={re.rowRef(s.id)}
            >
              <SectionRow
                section={s}
                last={i === shown.length - 1}
                canDrag={shown.length > 1}
                slide={re.slide(s.id)}
                lift={re.held === s.id ? re.lift : undefined}
                onMove={(dy) => re.move(s.id, shownIds, dy)}
                onCancel={re.cancel}
                onDrop={() => move(s.id)}
              />
            </View>
          ))}
        </View>
      ) : null}
      {shown.length > 1 ? <Text variant="small">{SHOP.sectionsDrag}</Text> : null}
      <View style={styles.add}>
        <View style={styles.addField}>
          <TextField
            label={SHOP.sectionAdd}
            value={name}
            onChangeText={setName}
            placeholder={SHOP.sectionPlaceholder}
            onSubmitEditing={submit}
            // Keep the keyboard up to add the next section (the web reads blurOnSubmit).
            submitBehavior="submit"
            blurOnSubmit={false}
          />
        </View>
        <Button label="+ Add" disabled={!name.trim()} onPress={submit} style={styles.addBtn} />
      </View>
    </Card>
  )
}

/**
 * One section: tap the name to rename, drag the handle to reorder. Under it, the items that always
 * go there; forgetting one leaves it with no section of its own.
 */
function SectionRow({
  section,
  last,
  canDrag,
  slide,
  lift,
  onMove,
  onCancel,
  onDrop,
}: {
  section: Section
  last: boolean
  canDrag: boolean
  slide: Animated.Value
  /** Set while it is held or settling: 1 held, 0 down. */
  lift?: Animated.Value
  onMove: (dy: number) => void
  onCancel: () => void
  onDrop: () => void
}) {
  const [editing, setEditing] = useState<string | null>(null)
  const drag = useDragRow({ onMove, onCancel, onDrop })
  const rename = useApiMutation(
    (a: { id: string; name: string }) => api.renameSection(a.id, a.name),
    stale.sections,
  )
  const setDefault = useApiMutation(
    (on: boolean) => api.setDefaultSection(section.id, on),
    stale.sections,
  )
  const remove = useApiMutation((id: string) => api.deleteSection(id), stale.sections)
  const forget = useApiMutation((item: string) => api.forgetSectionItem(item), stale.sections)
  const save = () => {
    const v = editing?.trim()
    if (v && v !== section.name) rename.mutate({ id: section.id, name: v })
    setEditing(null)
  }
  return (
    <Animated.View
      style={[
        styles.row,
        !last && styles.sep,
        { transform: [{ translateY: slide }] },
        lift && {
          backgroundColor: lift.interpolate({
            inputRange: [0, 1],
            outputRange: [colors.surface, colors.subtle],
          }),
        },
      ]}
    >
      {editing !== null ? (
        <View style={styles.edit}>
          <View style={styles.addField}>
            <TextField
              label={SHOP.sectionRename}
              value={editing}
              onChangeText={setEditing}
              onSubmitEditing={save}
              autoFocus
            />
          </View>
          <Button label={SHOP.save} small disabled={!editing.trim()} onPress={save} />
        </View>
      ) : (
        <View style={styles.top}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${SHOP.sectionRename} ${section.name}`}
            onPress={() => setEditing(section.name)}
            style={styles.name}
          >
            <Text variant="bodyStrong">{section.name}</Text>
            {section.isDefault ? <Text variant="small">{SHOP.sectionDefaultHint}</Text> : null}
          </Pressable>
          <Button
            label={section.isDefault ? SHOP.sectionNoDefault : SHOP.sectionMakeDefault}
            accessibilityLabel={`${
              section.isDefault ? SHOP.sectionNoDefault : SHOP.sectionMakeDefault
            }: ${section.name}`}
            variant="ghost"
            small
            onPress={() => setDefault.mutate(!section.isDefault)}
          />
          <Button
            label={`${SHOP.sectionDelete} ${section.name}. ${SHOP.sectionDeleteNote}`}
            icon="trash"
            iconOnly
            variant="ghost"
            small
            onPress={() => remove.mutate(section.id)}
          />
          {canDrag ? (
            <View
              {...drag.handlers}
              accessibilityRole="button"
              accessibilityLabel={`${SHOP.sectionDrag} ${section.name}`}
              style={styles.handle}
            >
              <Icon name="grip" size={18} color={colors.muted} />
            </View>
          ) : null}
        </View>
      )}
      {section.items.length && editing === null ? (
        <View style={styles.items}>
          <Text variant="small">{SHOP.sectionItems}:</Text>
          {section.items.map((it) => (
            <Pressable
              key={it}
              accessibilityRole="button"
              accessibilityLabel={`${SHOP.sectionForget} ${it} (${section.name})`}
              onPress={() => forget.mutate(it)}
              hitSlop={4}
              style={styles.item}
            >
              <Text variant="small" color={colors.ink}>
                {it}
              </Text>
              <Icon name="close" size={12} color={colors.muted} />
            </Pressable>
          ))}
        </View>
      ) : null}
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  group: {
    backgroundColor: colors.surface,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: 'hidden',
  },
  sep: { borderBottomWidth: 1, borderBottomColor: colors.separator },
  row: {
    paddingLeft: space.lg,
    paddingRight: space.xs,
    minHeight: 52,
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  items: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.xs,
    paddingBottom: space.md,
    paddingRight: space.sm,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.subtle,
  },
  lifted: { zIndex: 10 },
  name: { flex: 1, paddingVertical: space.md },
  edit: {
    flex: 1,
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'flex-end',
    paddingVertical: space.sm,
  },
  handle: { padding: space.sm, ...handleWeb },
  add: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-end', flexWrap: 'wrap' },
  addField: { flex: 1, minWidth: 200 },
  addBtn: { alignSelf: 'flex-end' },
})
