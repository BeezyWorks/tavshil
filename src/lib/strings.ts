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
  title: 'Settings, kitchen and about',
  people: {
    href: '/people',
    label: 'People',
    subtitle: 'Your household, guests and what each can eat',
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
  useSoon: 'Use soon',
  empty:
    'Nothing to buy yet. Add dishes to a meal and its ingredients appear here, or add your own.',
  nothing: 'Nothing to buy for this pick.',
  pantry: 'Probably in the pantry',
  cart: 'In the cart',
  add: 'Add something',
  all: 'All',
  stores: 'Stores',
  setUpStores: 'Set up stores',
  setUpHint: 'Buy carrots at Costco and milk at Trader Joe’s? Sort your list by store.',
  storeTitle: 'Where do you buy it?',
  storeDefault: 'Default',
  storeNone: 'Default store',
  storeAdd: 'Add a store',
  storePlaceholder: 'e.g. Costco',
  storeRename: 'Rename',
  storeMakeDefault: 'Make default',
  storeDelete: 'Delete',
  storeDeleteNote: 'Its items go back to the default store.',
  storeHelp:
    'Items with no store of their own are bought at the default store. Pick a store on any item and it is remembered.',
  storeEmpty: 'Nothing to buy at this store.',
  moveUp: 'Move up',
  moveDown: 'Move down',
  done: 'Done',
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

export const USE_SOON_LINK = {
  label: 'Use soon',
  subtitle: 'What to use up before it goes bad',
  href: '/use-soon',
}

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
} as const

/** Add items to the shopping list by Siri (iOS only): Siri writes to a Reminders list, Tavshil moves them over. */
export const SIRI = {
  title: 'Add items from Siri',
  hint: 'Say “Hey Siri, add carrots to my shopping list”. On this phone only.',
  explain:
    'Siri saves what you say to a Reminders list. Tavshil moves each new item from the list you pick onto your shopping list. It never touches your other lists. You can turn this off any time.',
  tips: [
    'Say “Hey Siri, add carrots to my shopping list”.',
    'To share with someone in your household, share that Reminders list with them in the Reminders app. Either phone can move the items over.',
    'Avoid having two Reminders lists with the same name.',
  ],
  turnOn: 'Turn on',
  turnOff: 'Turn off',
  cancel: 'Not now',
  denied:
    'Tavshil can’t read Reminders. Turn on Reminders for Tavshil in your phone’s Settings, then try again.',
  list: 'Which Reminders list',
  listHint: 'Items on this list move to your shopping list.',
  pickList: 'Pick a list',
  noLists: 'No Reminders lists found. Create one in the Reminders app, for example “Shopping”.',
  needList: 'Pick the list Siri saves to.',
  after: 'After importing',
  afterDelete: 'Delete it from Reminders',
  afterKeep: 'Keep it in Reminders',
  afterKeepHint: 'It’s marked done in Reminders when you check it off in Tavshil.',
  shoppingLink: 'Add items from Siri',
} as const
