import React from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

/** Keeps a bar fixed at the top of a page clear of the status bar. */
export function PinnedTop({ children }: { children: React.ReactNode }) {
  return <View style={{ paddingTop: useSafeAreaInsets().top }}>{children}</View>
}
