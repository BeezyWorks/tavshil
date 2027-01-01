import React from 'react'
import { SafeAreaView } from 'react-native-screens/experimental'

/**
 * Keeps a bar fixed at the top of a page clear of the status bar, and on iPad of the tab bar, which the app-wide
 * insets do not count.
 */
export function PinnedTop({ children }: { children: React.ReactNode }) {
  return (
    <SafeAreaView edges={{ top: true }} style={{ flex: 0 }}>
      {children}
    </SafeAreaView>
  )
}
