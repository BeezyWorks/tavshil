#!/usr/bin/env node
/**
 * Seeds weeknight dinners: a few quick recipes and a dinner with a main (and sometimes a side) on most weeknights of
 * this week and next. Run after seed-demo.mjs, or on its own:
 *
 *   node scripts/seed-dinners.mjs http://localhost:8787 dev-dev
 *
 * It first removes the weeknight dinners already on those two weeks, so it can be run again.
 */
const [base = 'http://localhost:8787', token = 'dev-dev'] = process.argv.slice(2)

async function call(method, path, body) {
  const prefix = token.startsWith('tsk_') ? '/v1' : '/api'
  const res = await fetch(`${base}${prefix}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : undefined
}

const ing = (text, extra = {}) => ({ text, ...extra })
const MEAT = { category: 'meat' }
const DAIRY = { category: 'dairy' }

async function recipe(title, fields) {
  const existing = await call('GET', `/recipes?q=${encodeURIComponent(title)}`)
  const hit = existing.results.find((r) => (r.title ?? r.recipeTitle) === title)
  if (hit) return hit.versionId
  const r = await call('POST', '/recipes', { recipeTitle: title, ...fields })
  return r.versionId ?? r.version?.id ?? r.versions?.[0]?.id
}

const v = {}
v.schnitzel = await recipe('Sheet-pan schnitzel', {
  servings: 4,
  course: 'main',
  category: 'meat',
  activeMinutes: 20,
  totalMinutes: 40,
  ingredients: [
    ing('1 1/2 lb chicken cutlets', { ingredient: MEAT }),
    ing('1 cup breadcrumbs'),
    ing('2 eggs', { ingredient: { allergens: ['egg'], category: 'parve' } }),
    ing('1/2 cup flour'),
    ing('1 tsp paprika'),
    ing('3 tbsp oil'),
    ing('1 lemon'),
  ],
  steps: [
    'Heat the oven to 425°F and oil a sheet pan.',
    'Dredge the cutlets in flour, egg, then seasoned breadcrumbs.',
    { text: 'Bake, turning once, until golden.', timerMinutes: 20, timerLabel: 'Schnitzel' },
    'Serve with lemon.',
  ],
})
v.shakshuka = await recipe('Shakshuka', {
  servings: 4,
  course: 'main',
  category: 'parve',
  activeMinutes: 15,
  totalMinutes: 30,
  ingredients: [
    ing('2 tbsp olive oil'),
    ing('1 onion'),
    ing('1 red pepper'),
    ing('3 cloves garlic'),
    ing('1 can (28 oz) crushed tomatoes'),
    ing('2 tsp cumin'),
    ing('1 tsp paprika'),
    ing('6 eggs', { ingredient: { allergens: ['egg'], category: 'parve' } }),
  ],
  steps: [
    'Soften the onion and pepper in the oil, then add the garlic and spices.',
    { text: 'Add the tomatoes and simmer until thick.', timerMinutes: 12, timerLabel: 'Sauce' },
    {
      text: 'Make wells, crack in the eggs and cover until set.',
      timerMinutes: 8,
      timerLabel: 'Eggs',
    },
  ],
})
v.tacos = await recipe('Beef tacos', {
  servings: 4,
  course: 'main',
  category: 'meat',
  activeMinutes: 20,
  totalMinutes: 25,
  ingredients: [
    ing('1 lb ground beef', { ingredient: MEAT }),
    ing('1 packet taco seasoning'),
    ing('8 small tortillas'),
    ing('1 head romaine'),
    ing('2 tomatoes'),
    ing('1 avocado'),
  ],
  steps: ['Brown the beef with the seasoning.', 'Warm the tortillas.', 'Fill and top.'],
})
v.salmon = await recipe('Honey-garlic salmon', {
  servings: 4,
  course: 'main',
  category: 'parve',
  activeMinutes: 10,
  totalMinutes: 25,
  ingredients: [
    ing('4 salmon fillets', { ingredient: { allergens: ['fish'], category: 'parve' } }),
    ing('3 tbsp honey'),
    ing('3 tbsp soy sauce'),
    ing('3 cloves garlic'),
    ing('1 tbsp oil'),
  ],
  steps: [
    'Whisk the honey, soy sauce and garlic.',
    { text: 'Roast the salmon with the glaze at 400°F.', timerMinutes: 14, timerLabel: 'Salmon' },
  ],
})
v.mac = await recipe('Stovetop mac and cheese', {
  servings: 6,
  course: 'main',
  category: 'dairy',
  activeMinutes: 20,
  totalMinutes: 25,
  ingredients: [
    ing('1 lb macaroni'),
    ing('3 tbsp butter', { ingredient: DAIRY }),
    ing('3 tbsp flour'),
    ing('3 cups milk', { ingredient: { allergens: ['milk'], category: 'dairy' } }),
    ing('3 cups shredded cheddar', { ingredient: DAIRY }),
  ],
  steps: [
    { text: 'Boil the macaroni until just tender.', timerMinutes: 9, timerLabel: 'Pasta' },
    'Melt the butter, whisk in the flour, then the milk, until thick.',
    'Stir in the cheese and the drained pasta.',
  ],
})
v.rice = await recipe('Garlic rice', {
  servings: 4,
  course: 'side',
  category: 'parve',
  activeMinutes: 5,
  totalMinutes: 25,
  ingredients: [
    ing('1 1/2 cups basmati rice'),
    ing('3 cups water'),
    ing('4 cloves garlic'),
    ing('2 tbsp oil'),
  ],
  steps: [
    'Fry the garlic in the oil.',
    { text: 'Add the rice and water and cook covered.', timerMinutes: 18, timerLabel: 'Rice' },
  ],
})

// Clear the weeknight dinners already on this week and next.
const weeks = [await call('GET', '/week')]
weeks.push(await call('GET', `/week?date=${nextDay(weeks[0].to)}`))
function nextDay(iso) {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}
for (const w of weeks)
  for (const d of w.days)
    for (const m of d.meals)
      if (m.slot === 'dinner' && !m.runKey && !m.holyDate && m.id)
        await call('DELETE', `/meals/${m.id}`)

// Sunday to Thursday dinners (Friday night belongs to Shabbat), skipping today's past.
const plan = [[v.schnitzel, v.rice], [v.shakshuka], [v.tacos], [v.salmon, v.rice], [v.mac]]
let made = 0
for (const w of weeks) {
  let i = 0
  for (const d of w.days) {
    if (d.weekday > 4 || d.eve || d.holyDay || d.date < w.today) continue
    if (d.weekday === 3 && made % 2 === 1) continue // leave a gap or two to drag into
    const dishes = plan[(i++ + made) % plan.length]
    const { meal } = await call('POST', '/meals', { date: d.date, slot: 'dinner' })
    for (const [n, versionId] of dishes.entries())
      await call('POST', `/meals/${meal.id}/dishes`, { course: n ? 'side' : 'main', versionId })
    made++
  }
}
console.log(`Seeded ${made} weeknight dinners.`)
