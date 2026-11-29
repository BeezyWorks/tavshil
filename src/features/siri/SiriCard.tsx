import { useQueryClient } from '@tanstack/react-query'
import React, { useCallback, useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import { Button, Card, Pill, SectionHeader, Segmented, Text } from '@/components'
import { SIRI } from '@/lib/strings'
import { colors, space } from '@/theme/tokens'

import type { ReminderList } from './bridge'
import { reminders } from './reminders'
import { runSiriSync } from './run'
import { setSiriSettings, useSiriSettings, useSiriSyncStatus } from './settings'
import { defaultList, describeSyncStatus, resolveList, type SiriMode } from './sync'

/** Settings card for the Siri bridge. Renders nothing off iOS. */
export function SiriCard() {
  const [settings] = useSiriSettings()
  const [lists, setLists] = useState<ReminderList[] | null>(null)
  const [denied, setDenied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const status = useSiriSyncStatus()
  const qc = useQueryClient()

  const load = useCallback(async () => {
    try {
      const all = await reminders.lists()
      setLists(all)
      return all
    } catch (e) {
      console.warn('Could not read Reminders lists.', e)
      setLists([])
      return []
    }
  }, [])

  // With it on, show this phone's lists (and notice if access was taken away in Settings).
  useEffect(() => {
    if (!reminders.supported || !settings.enabled) return
    let live = true
    void (async () => {
      const ok = (await reminders.permission().catch(() => 'denied')) === 'granted'
      if (!live) return
      setDenied(!ok)
      if (ok) await load()
    })()
    return () => {
      live = false
    }
  }, [settings.enabled, load])

  if (!reminders.supported) return null

  const turnOn = async () => {
    setBusy(true)
    try {
      const ok = await reminders.requestPermission().catch(() => false)
      setDenied(!ok)
      if (!ok) return
      const all = await load()
      const pick = defaultList(all)
      setSiriSettings({
        enabled: true,
        listId: pick?.id ?? null,
        listTitle: pick?.title ?? null,
      })
    } finally {
      setBusy(false)
    }
  }

  const turnOff = () => setSiriSettings({ enabled: false })
  const syncNow = async () => {
    setSyncing(true)
    try {
      await runSiriSync(qc, { force: true })
    } finally {
      setSyncing(false)
    }
  }
  const current = lists ? resolveList(lists, settings) : undefined

  return (
    <Card>
      <SectionHeader title={SIRI.title} hint={SIRI.hint} />
      {denied ? <Text color={colors.danger}>{SIRI.denied}</Text> : null}
      {!settings.enabled ? (
        <>
          <Text variant="small">{SIRI.explain}</Text>
          <View style={styles.row}>
            <Button label={SIRI.turnOn} loading={busy} onPress={turnOn} />
          </View>
        </>
      ) : (
        <>
          <Text variant="bodyStrong">{SIRI.list}</Text>
          {lists && lists.length === 0 && !denied ? (
            <Text variant="small">{SIRI.noLists}</Text>
          ) : null}
          {!current && lists && lists.length > 0 ? <Text>{SIRI.needList}</Text> : null}
          <View style={styles.row}>
            {(lists ?? []).map((l) => (
              <Pill
                key={l.id}
                label={l.title}
                selected={current?.id === l.id}
                onPress={() => setSiriSettings({ listId: l.id, listTitle: l.title })}
              />
            ))}
          </View>
          <Text variant="bodyStrong">{SIRI.after}</Text>
          <Segmented
            options={[
              { value: 'delete', label: SIRI.afterDelete },
              { value: 'keep', label: SIRI.afterKeep },
            ]}
            value={settings.mode}
            onChange={(mode: SiriMode) => setSiriSettings({ mode })}
          />
          {settings.mode === 'keep' ? <Text variant="small">{SIRI.afterKeepHint}</Text> : null}
          <Text variant="small">{SIRI.share}</Text>
          <Text variant="small" color={status?.kind === 'error' ? colors.danger : undefined}>
            {status ? describeSyncStatus(status, Date.now()) : SIRI.noSyncYet}
          </Text>
          <View style={styles.row}>
            <Button label={SIRI.syncNow} loading={syncing} onPress={syncNow} />
            <Button label={SIRI.turnOff} variant="secondary" onPress={turnOff} />
          </View>
        </>
      )}
    </Card>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
})
