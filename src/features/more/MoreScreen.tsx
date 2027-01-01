import React from 'react'

import { Card, ListRow, Screen } from '@/components'
import { NAV, NAV_MENU } from '@/lib/strings'

/** What is not a tab: Use soon, Kitchen, Settings, About. */
export function MoreScreen() {
  const rows = [NAV_MENU.useSoon, NAV_MENU.kitchen, NAV_MENU.settings, NAV_MENU.about]
  return (
    <Screen title={NAV.more.label}>
      <Card>
        {rows.map((r, i) => (
          <ListRow
            key={r.href}
            title={r.label}
            subtitle={r.subtitle}
            href={r.href}
            last={i === rows.length - 1}
          />
        ))}
      </Card>
    </Screen>
  )
}
