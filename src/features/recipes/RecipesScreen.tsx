import type { NutritionGoal } from '@tavshil/core/src/nutrition'
import React, { useEffect, useState } from 'react'
import { Keyboard, Platform, ScrollView, StyleSheet, View } from 'react-native'

import {
  Button,
  Card,
  Collapsible,
  Disclaimer,
  Empty,
  ListRow,
  Loading,
  Pill,
  Screen,
  SearchField,
  Segmented,
  Text,
  TextField,
  useLayout,
} from '@/components'
import { api } from '@/lib/api/client'
import {
  stale,
  useApiMutation,
  useCollections,
  useContacts,
  useHousehold,
  useRecipes,
  useTags,
  useToday,
} from '@/lib/api/hooks'
import {
  COURSES,
  type Cost,
  type Course,
  type Difficulty,
  type Kind,
  type RecipeFilters,
  type RecipeSort,
  type RecipeSummary,
} from '@/lib/api/types'
import { diffDays } from '@/lib/dates'
import { COURSE_LABEL, KIND_LABEL } from '@/lib/strings'
import { formatMinutes } from '@/lib/units'
import { useDebounced } from '@/lib/useDebounced'
import { colors, space } from '@/theme/tokens'

const SORTS: { value: RecipeSort; label: string }[] = [
  { value: 'relevance', label: 'Relevance' },
  { value: 'quickest', label: 'Quickest' },
  { value: 'easiest', label: 'Easiest' },
  { value: 'longest-unserved', label: 'Longest unserved' },
  { value: 'a-z', label: 'A to Z' },
  { value: 'protein', label: 'Most protein' },
  { value: 'fiber', label: 'Most fiber' },
]
const GOALS: { value: NutritionGoal; label: string }[] = [
  { value: 'high_protein', label: 'High protein' },
  { value: 'high_fiber', label: 'High fiber' },
  { value: 'low_calorie', label: 'Low calorie' },
  { value: 'low_carb', label: 'Low carb' },
]
const DIFFS: Difficulty[] = ['easy', 'average', 'a pain']
const COSTS: Cost[] = ['$', '$$', '$$$']
const KINDS: Kind[] = ['meat', 'dairy', 'parve']

const same = (a: RecipeFilters, b: RecipeFilters) =>
  JSON.stringify(strip(a)) === JSON.stringify(strip(b))
const strip = (f: RecipeFilters) => {
  const { sort: _s, ...rest } = f
  return Object.fromEntries(
    Object.entries(rest).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length)),
  )
}

export function RecipesScreen() {
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState<RecipeFilters>({})
  const [showFilters, setShowFilters] = useState(false)
  // While the search field has the keyboard (on a phone or tablet), the heading, sort and filters
  // fold away so the field rises to the top with the results right under it; they come back when
  // the keyboard goes.
  const [searching, setSearching] = useState(false)
  useEffect(() => {
    if (Platform.OS === 'web') return
    // Android only sends the "did" events.
    const hide = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'
    const sub = Keyboard.addListener(hide, () => setSearching(false))
    return () => sub.remove()
  }, [])
  const [newName, setNewName] = useState('')
  const [savedName, setSavedName] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  // Each pause in typing is one search, not each letter.
  const recipes = useRecipes(useDebounced(query, 200), filters)
  const { wide } = useLayout()
  const collections = useCollections()
  const household = useHousehold()
  const contacts = useContacts()
  const tags = useTags()
  const today = useToday()
  const saveCollection = useApiMutation(
    (name: string) => api.saveCollection(name, { ...filters, sort: undefined }),
    stale.collections,
  )

  const updateCollection = useApiMutation(
    (v: { id: string; name: string }) =>
      api.updateCollection(v.id, v.name, { ...filters, sort: undefined }),
    stale.collections,
  )
  const deleteCollection = useApiMutation(
    (id: string) => api.deleteCollection(id),
    stale.collections,
  )
  const clearAll = () => {
    setFilters({ sort: filters.sort })
    setSelectedId(null)
  }
  const selected = (collections.data ?? []).find((c) => c.id === selectedId)

  const set = (patch: Partial<RecipeFilters>) => setFilters((f) => ({ ...f, ...patch }))
  const toggle = <K extends keyof RecipeFilters>(k: K, v: RecipeFilters[K]) =>
    setFilters((f) => ({ ...f, [k]: f[k] === v ? undefined : v }))
  const people = [
    ...(household.data?.people ?? []),
    ...(contacts.data ?? []).flatMap((h) => h.people),
  ]
  const safeFor = filters.safeFor ?? []
  const activeCount = Object.keys(strip(filters)).length
  const sorted = !!filters.sort && filters.sort !== 'relevance'
  const inUse = activeCount + (sorted ? 1 : 0)
  const byNutrition =
    !!filters.nutrition?.length || filters.sort === 'protein' || filters.sort === 'fiber'

  return (
    <Screen
      title="Recipes"
      actions={
        <Button
          label="Import a recipe"
          icon="plus"
          iconOnly={!wide}
          href="/recipes/import"
          variant="soft"
        />
      }
      headHidden={searching}
    >
      <SearchField
        value={query}
        onChangeText={setQuery}
        placeholder="Search recipes, ingredients, variations"
        onFocus={() => Platform.OS !== 'web' && setSearching(true)}
        onBlur={() => setSearching(false)}
      />

      <View style={styles.foldOuter}>
        <Collapsible open={!searching} duration={320}>
          <View style={styles.foldInner}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.pillRow}
            >
              <Pill
                label={`Sort and filter${inUse ? ` · ${inUse}` : ''} ${showFilters ? '▴' : '▾'}`}
                onPress={() => setShowFilters(!showFilters)}
              />
              {(collections.data ?? []).map((c) => {
                const on = selectedId === c.id || (activeCount > 0 && same(filters, c.filters))
                return (
                  <Pill
                    key={c.id}
                    label={c.name}
                    selected={on}
                    onPress={() => {
                      if (on) return clearAll()
                      setFilters({ ...c.filters, sort: filters.sort })
                      setSelectedId(c.id)
                      setEditName(c.name)
                    }}
                  />
                )
              })}
              {activeCount && !showFilters ? (
                <Button label="Clear" variant="ghost" small onPress={clearAll} />
              ) : null}
            </ScrollView>
            {/* Cancels the gap above it while it is shut. */}
            <View style={!showFilters && styles.shut}>
              <Collapsible open={showFilters}>
                <Card padded={false}>
                  <View style={styles.filterBody}>
                    <FilterGroup label="Sort by">
                      <Segmented
                        options={SORTS}
                        value={filters.sort ?? 'relevance'}
                        onChange={(v) => set({ sort: v })}
                      />
                    </FilterGroup>
                    <FilterGroup label="Course">
                      <Single
                        value={filters.course}
                        options={COURSES.map((c) => ({ value: c, label: COURSE_LABEL[c] }))}
                        onChange={(v) => set({ course: v })}
                      />
                    </FilterGroup>
                    <FilterGroup label="Meat, dairy or parve">
                      <Single
                        value={filters.kind}
                        options={KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))}
                        onChange={(v) => set({ kind: v })}
                      />
                    </FilterGroup>
                    {tags.data?.length ? (
                      <FilterGroup label="Tags">
                        {tags.data.slice(0, 30).map((t) => {
                          const on = !!filters.tags?.some(
                            (x) => x.toLowerCase() === t.tag.toLowerCase(),
                          )
                          return (
                            <Pill
                              key={t.tag}
                              label={`${t.tag} (${t.recipes})`}
                              selected={on}
                              onPress={() => {
                                const cur = filters.tags ?? []
                                set({
                                  tags: on
                                    ? cur.filter((x) => x.toLowerCase() !== t.tag.toLowerCase())
                                    : [...cur, t.tag],
                                })
                              }}
                            />
                          )
                        })}
                      </FilterGroup>
                    ) : null}
                    <FilterGroup label="Safe for">
                      {people.map((p) => (
                        <Pill
                          key={p.id}
                          label={p.name}
                          selected={safeFor.includes(p.id)}
                          onPress={() =>
                            set({
                              safeFor: safeFor.includes(p.id)
                                ? safeFor.filter((x) => x !== p.id)
                                : [...safeFor, p.id],
                            })
                          }
                        />
                      ))}
                    </FilterGroup>
                    <FilterGroup label="More">
                      <Pill
                        label="Pesach-friendly"
                        selected={!!filters.pesachFriendly}
                        onPress={() => toggle('pesachFriendly', true)}
                      />
                      <Pill
                        label="Under 45 min"
                        selected={filters.underMinutes === 45}
                        onPress={() => toggle('underMinutes', 45)}
                      />
                      <Pill
                        label="Not served in 4 weeks"
                        selected={filters.notServedWeeks === 4}
                        onPress={() => toggle('notServedWeeks', 4)}
                      />
                    </FilterGroup>
                    <FilterGroup label="Nutrition, per serving">
                      {GOALS.map((g) => (
                        <Pill
                          key={g.value}
                          label={g.label}
                          selected={!!filters.nutrition?.includes(g.value)}
                          onPress={() => {
                            const cur = filters.nutrition ?? []
                            set({
                              nutrition: cur.includes(g.value)
                                ? cur.filter((x) => x !== g.value)
                                : [...cur, g.value],
                            })
                          }}
                        />
                      ))}
                    </FilterGroup>
                    <FilterGroup label="Difficulty">
                      <Single
                        value={filters.difficulty}
                        options={DIFFS.map((d) => ({ value: d, label: d }))}
                        onChange={(v) => set({ difficulty: v })}
                      />
                    </FilterGroup>
                    <FilterGroup label="Cost">
                      <Single
                        value={filters.cost}
                        options={COSTS.map((c) => ({ value: c, label: c }))}
                        onChange={(v) => set({ cost: v })}
                      />
                    </FilterGroup>
                    <Button label="Clear filters" variant="ghost" small onPress={clearAll} />
                    {selected ? (
                      <View style={{ gap: space.sm }}>
                        <Text variant="label">Editing saved filter</Text>
                        <TextField
                          accessibilityLabel="Saved filter name"
                          value={editName}
                          onChangeText={setEditName}
                        />
                        <View style={styles.saveRow}>
                          <Button
                            label="Save changes"
                            variant="secondary"
                            disabled={!editName.trim()}
                            loading={updateCollection.isPending}
                            onPress={() =>
                              updateCollection.mutateAsync({
                                id: selected.id,
                                name: editName.trim(),
                              })
                            }
                          />
                          <Button
                            label="Delete"
                            variant="ghost"
                            loading={deleteCollection.isPending}
                            onPress={async () => {
                              await deleteCollection.mutateAsync(selected.id)
                              clearAll()
                            }}
                          />
                        </View>
                        <Text variant="small">
                          Change the filters above, then Save changes to update “{selected.name}”.
                        </Text>
                      </View>
                    ) : activeCount > 0 ? (
                      <View style={{ gap: space.sm }}>
                        <Text variant="label">Filter name</Text>
                        <View style={styles.saveRow}>
                          <View style={{ flex: 1, minWidth: 180 }}>
                            <TextField
                              accessibilityLabel="Filter name"
                              value={newName}
                              onChangeText={(t) => {
                                setNewName(t)
                                setSavedName('')
                              }}
                              placeholder="e.g. Sheva brachot"
                            />
                          </View>
                          <Button
                            label="Save filter"
                            variant="secondary"
                            disabled={!newName.trim()}
                            loading={saveCollection.isPending}
                            onPress={async () => {
                              const name = newName.trim()
                              await saveCollection.mutateAsync(name)
                              setNewName('')
                              setSavedName(name)
                            }}
                          />
                        </View>
                        <Text variant="small">
                          {savedName
                            ? `Saved. “${savedName}” is now in the Saved row.`
                            : 'Adds it to the Saved row so you can switch these filters back on in one tap.'}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </Card>
              </Collapsible>
            </View>
          </View>
        </Collapsible>
      </View>

      {recipes.isLoading || !recipes.data ? (
        <Loading />
      ) : recipes.data.length === 0 && activeCount === 0 && !query.trim() ? (
        <FirstRun />
      ) : recipes.data.length === 0 ? (
        <Empty>No recipes match. Loosen a filter.</Empty>
      ) : (
        <Card>
          <Text variant="small">
            {recipes.data.length} recipe{recipes.data.length === 1 ? '' : 's'}
          </Text>
          {recipes.data.map((r, i) => (
            <ListRow
              key={r.id}
              title={r.title}
              subtitle={facts(r, { today, nutrition: byNutrition })}
              href={`/recipes/${r.id}`}
              last={i === recipes.data.length - 1}
            >
              {r.unsafeFor.map((u) => (
                <Text key={u.personId} variant="small" color={colors.warn}>
                  {u.personName}: {u.reason}
                </Text>
              ))}
            </ListRow>
          ))}
        </Card>
      )}
      {safeFor.length ? <Disclaimer /> : null}
    </Screen>
  )
}

/** One line under a recipe's name: what it is, how long it takes, and when it was last served. */
function facts(r: RecipeSummary, { today, nutrition }: { today?: string; nutrition: boolean }) {
  const weeks = r.lastServed && today ? Math.round(diffDays(r.lastServed, today) / 7) : null
  return [
    COURSE_LABEL[r.course],
    r.kinds.map((k) => KIND_LABEL[k]).join(' or '),
    formatMinutes(r.totalMin),
    r.difficulty === 'average' ? '' : r.difficulty,
    nutrition && r.nutrition?.proteinG !== undefined
      ? `${Math.round(r.nutrition.proteinG)} g protein`
      : '',
    nutrition && r.nutrition?.fiberG !== undefined
      ? `${Math.round(r.nutrition.fiberG)} g fiber`
      : '',
    r.pesachFriendly ? (r.pesachKitniyot ? 'Pesach, with kitniyot' : 'Pesach') : '',
    r.versionCount > 1 ? `${r.versionCount} variations` : '',
    weeks === null ? '' : weeks < 1 ? 'served this week' : `served ${weeks} wk ago`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** A new household has no recipes: point at the two ways to get some. */
function FirstRun() {
  return (
    <Card tone="subtle">
      <Text variant="h2" accessibilityRole="header">
        No recipes yet
      </Text>
      <Text>
        Paste one in, or let your AI do the typing: ask it to add your recipes, and it will
        structure them for you.
      </Text>
      <View style={styles.wrapRow}>
        <Button label="Import a recipe" href="/recipes/import" />
        <Button label="Connect your AI" href="/settings" variant="secondary" />
      </View>
    </Card>
  )
}

/** Pick one, or "Any" for no restriction. Multi-select groups stay as toggle chips. */
function Single<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T | undefined
  options: { value: T; label: string }[]
  onChange: (v: T | undefined) => void
}) {
  return (
    <Segmented<T | 'any'>
      options={[{ value: 'any', label: 'Any' }, ...options]}
      value={value ?? 'any'}
      onChange={(v) => onChange(v === 'any' ? undefined : v)}
    />
  )
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="label">{label}</Text>
      <View style={styles.wrapRow}>{children}</View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'flex-end' },
  pillRow: { gap: space.sm, alignItems: 'center' },
  filterBody: {
    padding: space.lg,
    gap: space.md,
  },
  saveRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, alignItems: 'center' },
  foldOuter: { marginBottom: -space.xl },
  foldInner: { gap: space.xl, paddingBottom: space.xl },
  shut: { marginTop: -space.xl },
})
