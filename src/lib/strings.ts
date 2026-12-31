/** UI strings in one place so other languages can be added later. */
export const DISCLAIMER =
  'Tavshil helps you check, but it can’t guarantee a dish is safe. Confirm allergies with your guests.'

export const KIND_LABEL = { meat: 'Meat', dairy: 'Dairy', parve: 'Parve' } as const

export const COURSE_LABEL: Record<string, string> = {
  main: 'Main',
  side: 'Side',
  salad: 'Salad',
  soup: 'Soup',
  starter: 'Starter',
  challah: 'Challah',
  dessert: 'Dessert',
  other: 'Other',
}

/** Version names that mean "the only one": not worth repeating next to the dish name. */
const PLAIN_VERSION = new Set(['', 'classic', 'original', 'default'])

/**
 * A dish with its version, without nesting parentheses: "Brownies (Fudgy)", but
 * "Potato kugel: Pesach (potato starch)" when the version name already has brackets.
 */
export function dishName(title: string, version?: string | null): string {
  const v = (version ?? '').trim()
  if (PLAIN_VERSION.has(v.toLowerCase()) || v.toLowerCase() === title.trim().toLowerCase())
    return title
  return v.includes('(') ? `${title}: ${v}` : `${title} (${v})`
}

/** The app's sections. The tabs and the web nav pick from these. */
export const NAV = {
  plan: { href: '/', label: 'Plan' },
  shopping: { href: '/shopping', label: 'Shopping' },
  recipes: { href: '/recipes', label: 'Recipes' },
  people: { href: '/people', label: 'People' },
  more: { href: '/more', label: 'More' },
} as const

/** The web gear menu and the More screen. */
export const NAV_MENU = {
  title: 'Settings, kitchen, use soon and about',
  people: {
    href: '/people',
    label: 'People',
    subtitle: 'Your household, guests and what each can eat',
  },
  useSoon: {
    href: '/use-soon',
    label: 'Use soon',
    subtitle: 'What to use up before it goes bad',
  },
  shopping: {
    href: '/shopping-settings',
    label: 'Shopping settings',
    subtitle: 'Sections and adding items from Siri',
  },
  kitchen: {
    href: '/kitchen',
    label: 'Kitchen',
    subtitle: 'Pots, pans and appliances, and what each is kept for',
  },
  settings: {
    href: '/settings',
    label: 'Settings',
    subtitle: 'Household, units, API keys and connecting your AI',
  },
  about: {
    href: '/about',
    label: 'About and support',
    subtitle: 'Contact us, the privacy policy and deleting your account',
  },
} as const

export const NEXT_PREP = 'Next prep'

/** Prep: Plan's To do view and the prep panels. */
export const PREP = {
  prepFor: 'To do for',
  pickMeals: 'Which meals?',
  pickMealsHint: 'Pick the meals you are prepping for. The list shows only their tasks.',
  title: 'Prep',
  empty: 'Add dishes to a meal and its prep appears here, worked back from when you serve.',
  nothing: 'Nothing to prep for this pick.',
  left: (n: number) => (n === 1 ? '1 task left' : `${n} tasks left`),
  passive: 'Passive',
  sitsUntil: (t: string) => `Passive · until ${t}`,
  guessed: '30 min guessed · Add times',
  cook: 'Cooking mode',
} as const

/** The Shopping screen. */
export const SHOP = {
  title: 'Shopping',
  settings: 'Shopping settings',
  settingsSubtitle: 'Sections and adding items from Siri.',
  empty:
    'Nothing to buy yet. Add dishes to a meal and its ingredients appear here, or add your own.',
  nothing: 'Nothing to buy for this pick.',
  pantry: 'Probably in the pantry',
  later: 'Later',
  cart: 'In the cart',
  add: 'Add something',
  all: 'All',
  shoppingFor: 'Shopping for',
  everything: 'Everything',
  pickMeals: 'What are you shopping for?',
  pickMealsHint: 'Pick the meals you are buying for. The list shows only what they need.',
  quickPicks: 'Quick picks',
  done: 'Done',
  addTo: (section: string) => `Add to ${section}`,
  sections: 'Sections',
  sectionsHint: 'Sort your list by store (Costco, Trader Joe’s) or by aisle (Produce, Dairy).',
  sectionsDrag: 'Drag to set the order.',
  sectionNew: 'New section',
  sectionTitle: 'Section',
  moveTo: 'Move to',
  bought: (name: string) => `${name} bought`,
  undo: 'Undo',
  noSection: 'No section',
  sectionDefault: 'Default',
  sectionDefaultHint: 'Items without a section go here.',
  sectionNoDefault: 'Clear default',
  sectionAdd: 'Add a section',
  sectionPlaceholder: 'e.g. Costco or Produce',
  sectionRename: 'Rename',
  sectionMakeDefault: 'Make default',
  sectionDelete: 'Delete',
  sectionDeleteNote: 'Its items lose their section.',
  sectionDrag: 'Drag to reorder',
  sectionItems: 'Always here',
  sectionForget: 'Forget',
  sectionEmpty: 'Drag items here',
  sectionThisTrip: 'This trip',
  emptyPick: 'Nothing to buy in these sections.',
  always: (item: string, section: string) => `Always get ${item} at ${section}?`,
  justThisTime: 'Just this time',
  alwaysYes: 'Always',
  forgetAsk: (item: string, section: string) => `Stop putting ${item} in ${section}?`,
  forgetYes: 'Stop',
  cancel: 'Cancel',
  save: 'Save',
} as const

/** The Plan page and the dinner flow. */
export const PLAN = {
  thisWeek: 'This week',
  tonight: 'Tonight',
  cook: 'Cook',
  addDinner: 'Add dinner',
  addDinnerHint: 'Nothing planned for tonight yet',
  addMeal: '+ Meal',
  add: 'Add',
  prepNext: 'Prep next',
  all: 'All',
  toBuy: 'To buy',
  list: 'List',
  change: 'Change',
  editMeal: (slot: string) => `Edit ${slot}`,
  done: 'Done',
  close: 'Close',
  addDish: 'Add a dish',
  addAMeal: 'Add a meal',
  pastTitle: 'This meal has passed',
  pastNote: 'Past meals are read-only, so dishes can’t be added or removed.',
  noDishes: 'No dishes were planned.',
  addDishPlaceholder: 'Search your recipes or type a dish',
  removeMeal: (slot: string) => `Remove this ${slot}`,
  cookedLately: 'Cooked lately',
  somethingElse: 'Something else',
  prep: 'Prep',
  recipe: 'Recipe',
  meals: 'Meals',
  todo: 'To do',
  allPrep: 'All prep, by day',
  alsoPrep: 'Also to do',
  addsTo: (slot: string, n: number) =>
    `Adds to this ${slot}${n ? ` (${n} ${n === 1 ? 'dish' : 'dishes'} so far)` : ''}`,
  makesNew: (slot: string) => `Starts a ${slot} on this day`,
  nothingToPrep: 'Nothing to prep this day.',
  today: 'Today',
  noRecipe: 'No recipe',
  hostAMeal: 'Host a meal…',
} as const

export const REMINDERS = {
  title: 'Prep reminders',
  settingsHint: 'A nudge for the prep that has to start early. On this phone only.',
  prePrep: 'Thaw, marinate, soak, rise',
  prePrepHint: 'Things you’d forget. Recommended.',
  cooking: 'Start cooking',
  cookingHint: '“Start the kugel by 2:00 pm”',
  lead: 'Remind me',
  leadLabel: { 0: 'At the time', 15: '15 min before', 30: '30 min before', 60: '60 min before' },
  restTitle: 'Never on Shabbat or Yom Tov',
  restBody:
    'Nothing rings once candles are lit. A reminder that would fall then comes earlier instead, before candle lighting.',
  footnote:
    'Reminders are set on this phone. They update whenever the plan changes and the app is opened.',
  denied:
    'Notifications are off for Tavshil. Turn them on in your phone’s Settings to get reminders.',
} as const

export interface QuickConstraint {
  key: string
  label: string
  tagType: 'allergen' | 'diet' | 'kashrut-sourcing'
  tag: string
  kind: 'medical' | 'religious' | 'preference'
  severity: 'strict' | 'flexible'
}

/**
 * One-tap picks for "can't eat" when adding people. Allergies are strict (the dish can't be at the meal); diets
 * are flexible (they eat around it); sourcing standards are strict. Anything finer is set on the person page.
 */
export const QUICK_CONSTRAINTS: QuickConstraint[] = [
  ...(
    [
      ['peanut', 'Peanuts'],
      ['tree nuts', 'Tree nuts'],
      ['sesame', 'Sesame'],
      ['egg', 'Eggs'],
      ['dairy', 'Dairy'],
      ['gluten', 'Gluten'],
      ['fish', 'Fish'],
      ['soy', 'Soy'],
    ] as const
  ).map(([tag, label]) => ({
    key: `allergen:${tag}`,
    label,
    tagType: 'allergen' as const,
    tag,
    kind: 'medical' as const,
    severity: 'strict' as const,
  })),
  ...(
    [
      ['vegetarian', 'Vegetarian'],
      ['vegan', 'Vegan'],
    ] as const
  ).map(([tag, label]) => ({
    key: `diet:${tag}`,
    label,
    tagType: 'diet' as const,
    tag,
    kind: 'preference' as const,
    severity: 'flexible' as const,
  })),
  ...(
    [
      ['chalav_yisrael', 'Chalav Yisrael'],
      ['pat_yisrael', 'Pat Yisrael'],
      ['glatt', 'Glatt only'],
    ] as const
  ).map(([tag, label]) => ({
    key: `sourcing:${tag}`,
    label,
    tagType: 'kashrut-sourcing' as const,
    tag,
    kind: 'religious' as const,
    severity: 'strict' as const,
  })),
]

export const INVITES = {
  title: 'People in your household',
  hint: 'Someone who joins shares your recipes, meals, shopping list and use-soon list.',
  invite: 'Invite someone',
  you: 'You',
  owner: 'Owner',
  member: 'Member',
  pending: 'Open invites',
  revoke: 'Revoke',
  copy: 'Copy link',
  share: 'Share link',
  copied: 'Link copied. Send it to the person you want to join.',
  created: 'Invite link ready. It works once.',
  shareMessage: (household: string) => `Join ${household} on Tavshil:`,
  expires: (when: string) => `Expires ${when}`,
  joinTitle: (household: string) => `Join ${household}`,
  joinLead: (household: string) => `You’ve been invited to join ${household} on Tavshil.`,
  joinWhat:
    'You’ll share the household’s recipes, meals, shopping list and use-soon list. Your own recipes and contacts come with you. Meals, pantry and kitchen equipment from your current household stay behind.',
  joinButton: (household: string) => `Join ${household}`,
  joinSignIn: (household: string) => `Sign in to join ${household}`,
  gone: 'This invite isn’t valid',
  goneBody:
    'It may have expired, been used already or been revoked. Ask the person who sent it for a new link.',
  conflict:
    'You share your household with other people. Leave it first (Settings), then open the link again.',
  already: 'You’re already in this household.',
  goToPlan: 'Go to the plan',
  whoTitle: 'Which one is you?',
  whoHint: (household: string) =>
    `These people are already listed in ${household}. Pick yourself so you aren’t added twice.`,
  whoNone: 'None of these',
} as const

/** Removing people and households, and merging someone who is listed twice. */
export const REMOVE = {
  remove: 'Remove',
  person: 'Remove from household',
  personTitle: (name: string) => `Remove ${name}?`,
  personBody: (name: string, household: string) =>
    `${name} comes off ${household} and every meal. Their constraints, notes, likes and history are deleted. This can’t be undone.`,
  memberBody: (name: string) =>
    `${name} loses access to your recipes, meals and lists, and gets a household of their own. They take the recipes they added and their own profile.`,
  household: 'Delete household',
  householdTitle: (name: string) => `Delete ${name}?`,
  householdBody:
    'Everyone in it comes off your meals, and their constraints, notes, likes and history are deleted. This can’t be undone.',
  leave: 'Leave household',
  leaveTitle: (household: string) => `Leave ${household}?`,
  leaveBody:
    'You get a household of your own, with your profile and the recipes you added. Meals, contacts, lists and everyone else’s recipes stay here.',
  mergeTitle: 'Listed twice?',
  mergeHint: (name: string) =>
    `If ${name} is also here under another entry, pick it. Constraints, notes, meals and history move there, and this entry goes away.`,
  mergeAction: 'Merge',
  mergeConfirmTitle: (from: string, into: string) => `Merge ${from} into ${into}?`,
  mergeConfirmBody: (into: string) =>
    `Everything saved here moves to ${into}, and this entry is removed. This can’t be undone.`,
  hasAccount: 'has an account',
} as const

/** Add items to the shopping list by Siri (iOS only): Siri writes to a Reminders list, Tavshil moves them over. */
export const SIRI = {
  title: 'Add items from Siri',
  hint: 'Say “Hey Siri, add carrots to my shopping list.” This phone only.',
  explain: 'Siri saves to a Reminders list; Tavshil moves new items from it onto your list.',
  share: 'To let your household add too, share the Reminders list with them.',
  turnOn: 'Turn on',
  turnOff: 'Turn off',
  denied: 'Tavshil can’t read Reminders. Allow it in your phone’s Settings, then try again.',
  list: 'Reminders list',
  noLists: 'No Reminders lists found. Create one in Reminders, e.g. “Shopping”.',
  needList: 'Pick the list Siri saves to.',
  after: 'After importing',
  afterDelete: 'Delete from Reminders',
  afterKeep: 'Keep in Reminders',
  afterKeepHint: 'Checked off here, marked done there.',
  syncNow: 'Sync now',
  noSyncYet: 'Not synced yet on this phone.',
  justNow: 'just now',
  minutesAgo: (n: number) => `${n} min ago`,
  hoursAgo: (n: number) => `${n} h ago`,
  daysAgo: (n: number) => (n === 1 ? '1 day ago' : `${n} days ago`),
  steps: {
    permission: 'checking access to Reminders',
    lists: 'reading your Reminders lists',
    read: 'reading the list',
    send: 'sending to Tavshil',
    update: 'updating Reminders',
  },
  statusNoPermission: (when: string) => `Last sync ${when}: no access to Reminders.`,
  statusNoList: (when: string) => `Last sync ${when}: the chosen list wasn’t found on this phone.`,
  statusNothing: (when: string, list: string, open: number, usable: number) =>
    `Last sync ${when}: ${open === 1 ? '1 open reminder' : `${open} open reminders`} in “${list}”` +
    (open > usable ? `, ${open - usable} without a creation date (skipped)` : '') +
    ', nothing to add.',
  statusSent: (
    when: string,
    list: string,
    sent: number,
    imported: number,
    pending: number,
    removed: number,
  ) =>
    `Last sync ${when}: sent ${sent} from “${list}”, ${imported} added` +
    (pending ? `, ${pending} waiting on another phone` : '') +
    (removed ? `, ${removed} removed from Reminders` : '') +
    '.',
  statusError: (when: string, step: string, message: string) =>
    `Last sync ${when} failed while ${step}: ${message}`,
  shoppingLink: 'Add items from Siri',
  settingsHint: 'Say it to Siri and it lands on your shopping list.',
} as const

/** The device key the phone mints for the shopping widget and the Apple Watch (shown in the API keys list). */
export const DEVICES = {
  keyName: 'Apple Watch and widgets',
} as const
