import { Platform } from 'react-native'

import type { IconName } from '@/components/Icon'
import { NAV } from '@/lib/strings'

export type Section = keyof typeof NAV

export const SECTION_ICON: Record<Section, IconName> = {
  plan: 'calendar',
  shopping: 'cart',
  recipes: 'book',
  people: 'people',
  more: 'more',
}

/** Wide web: the pill. The rest lives behind the gear. */
export const WIDE_TABS: Section[] = ['plan', 'shopping', 'recipes', 'people']
/** Phones (and narrow web). */
export const NARROW_TABS: Section[] = ['plan', 'shopping', 'recipes', 'people', 'more']

/** Whether the top nav's gear menu is on screen (wide web and Android); iOS uses native tabs. */
export function hasTopGear(wide: boolean): boolean {
  return Platform.OS !== 'ios' && wide
}

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`)

/** Which section a path belongs to, for highlighting the nav. */
export function sectionOf(path: string): Section {
  if (under(path, '/shopping') || under(path, '/shopping-settings')) return 'shopping'
  if (under(path, '/recipes')) return 'recipes'
  if (under(path, '/people')) return 'people'
  if (
    under(path, '/more') ||
    under(path, '/kitchen') ||
    under(path, '/settings') ||
    under(path, '/reminders') ||
    under(path, '/use-soon')
  )
    return 'more'
  return 'plan'
}
