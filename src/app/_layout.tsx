import { BricolageGrotesque_700Bold } from '@expo-google-fonts/bricolage-grotesque'
import {
  InstrumentSans_400Regular,
  InstrumentSans_500Medium,
  InstrumentSans_600SemiBold,
} from '@expo-google-fonts/instrument-sans'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { useFonts } from 'expo-font'
import { Stack, usePathname } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import React, { useEffect, useRef, useState } from 'react'
import { StyleSheet } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

import { StatusBarCover, WindowFrame } from '@/components'
import { refreshAccount, useAccount } from '@/features/account/store'
import { configureNotifications, useTimerTapRouting } from '@/features/cook/notifications'
import { AlarmBanner } from '@/features/cook/AlarmBanner'
import { timerActions, useTimerAlarm } from '@/features/cook/timers'
import { api } from '@/lib/api/client'
import { useLive } from '@/lib/api/live'
import {
  createQueryClient,
  persistOptions,
  useOfflineWarmup,
  useRefetchOnForeground,
} from '@/lib/api/offline'
import { useTicks } from '@/lib/api/useTicks'
import { colors } from '@/theme/tokens'

configureNotifications()

/**
 * Timer plumbing that must live above every screen: routes a tapped notification to its step, plays
 * the alarm and shows its banner. Mounted after the Stack so navigation is ready.
 */
function TimerTapRouting() {
  // Tapping the notification is as good as silencing: you are looking at the timer now.
  useTimerTapRouting(timerActions.silence)
  const ringing = useTimerAlarm()
  return <AlarmBanner entry={ringing} />
}

/** Cooking mode is dark and never scrolls under the clock; every other page is cream and needs the strip. */
function StatusBarArea() {
  const cooking = usePathname().startsWith('/cook')
  return (
    <>
      <StatusBar style={cooking ? 'light' : 'dark'} />
      {cooking ? null : <StatusBarCover />}
    </>
  )
}

export default function RootLayout() {
  // Hold the first paint until the faces are ready (or have failed: the fallback stack is a sans).
  const [fontsReady, fontError] = useFonts({
    BricolageGrotesque_700Bold,
    InstrumentSans_400Regular,
    InstrumentSans_500Medium,
    InstrumentSans_600SemiBold,
  })
  const [client] = useState(createQueryClient)
  const { user, status } = useAccount()
  const signedIn = status === 'signedIn'
  useOfflineWarmup(client, signedIn)
  useTicks(client, signedIn ? (user?.id ?? null) : null, api.setShoppingChecked)
  useLive(client, signedIn)
  useRefetchOnForeground()

  useEffect(() => {
    void refreshAccount()
  }, [])
  // Another person's data must never show up for the next sign-in.
  const userId = user?.id ?? null
  const lastUser = useRef(userId)
  useEffect(() => {
    const before = lastUser.current
    lastUser.current = userId
    // Leaving or switching accounts drops the cache; the first sign-in has nothing to drop.
    if (before !== null && before !== userId) client.clear()
  }, [client, userId])

  if (!fontsReady && !fontError) return null
  return (
    <GestureHandlerRootView style={StyleSheet.absoluteFill}>
      <PersistQueryClientProvider client={client} persistOptions={persistOptions}>
        <WindowFrame>
          <Stack
            screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.ground } }}
          />
          <StatusBarArea />
          <TimerTapRouting />
        </WindowFrame>
      </PersistQueryClientProvider>
    </GestureHandlerRootView>
  )
}
