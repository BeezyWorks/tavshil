/**
 * The single place the UI gets data from. Screens call `api.*` (through the hooks in `hooks.ts`)
 * and never import an implementation directly. `real.ts` talks to the REST API; `mock.ts` is the
 * in-memory demo, chosen with `EXPO_PUBLIC_USE_MOCK=1`.
 */
import { USE_MOCK } from '@/lib/config'

import { realApi } from './real'
import type {
  AddDishInput,
  UpdateDishInput,
  ApiKey,
  CalendarDay,
  Collection,
  TagCount,
  ConstraintInput,
  Course,
  CreatedApiKey,
  DisplayPrefs,
  Household,
  CreatedInvite,
  HouseholdInfo,
  InvitePreview,
  HostedMeal,
  HostedPage,
  HouseholdLocation,
  Id,
  ImportPreview,
  ImportResult,
  ISODate,
  Kind,
  KitchenItem,
  Meal,
  MealDetail,
  MealPatch,
  MealRecipeSearch,
  MenuItemInput,
  NewMealInput,
  NewPerson,
  Occasion,
  PantryList,
  Person,
  PlanView,
  PrepDay,
  Recipe,
  RecipeFilters,
  RecipeShare,
  RecipeSummary,
  RecipeVersion,
  SharedRecipe,
  ShoppingLine,
  ReminderImportItem,
  ReminderImportResult,
  Section,
  SuggestionResult,
  TimerOp,
  TimersView,
  VersionEdit,
} from './types'

export interface TavshilApi {
  // Household and settings
  getHouseholdInfo(): Promise<HouseholdInfo>
  updateHousehold(patch: { name?: string; location?: HouseholdLocation }): Promise<HouseholdInfo>
  getPrefs(): Promise<DisplayPrefs>
  setPrefs(prefs: Partial<DisplayPrefs>): Promise<DisplayPrefs>
  createInvite(): Promise<CreatedInvite>
  revokeInvite(id: Id): Promise<void>
  previewInvite(token: string): Promise<InvitePreview>
  /** Joins the household the invite belongs to (409 when you share your household with others). */
  /** `personId`: the person already in the household who is the joiner; the two are merged. */
  acceptInvite(token: string, personId?: Id): Promise<{ householdId: Id; joined: boolean }>
  /** Owner only: a member with an account goes back to a household of their own. */
  removeMember(userId: string): Promise<void>
  /** For a member who is not the owner. */
  leaveHousehold(): Promise<void>
  listApiKeys(): Promise<ApiKey[]>
  /** `name` says what the key is for (it shows in the key list). */
  createApiKey(scope: 'read' | 'write', name?: string): Promise<CreatedApiKey>
  revokeApiKey(id: Id): Promise<void>

  // Planning
  getUpcoming(): Promise<Occasion[]>
  getCalendar(range: { from: ISODate; to: ISODate }): Promise<CalendarDay[]>
  getMeal(mealId: Id): Promise<MealDetail>
  /** `time` is 24-hour "18:30". */
  createMeal(date: ISODate, name: string, time?: string): Promise<Meal>
  deleteMeal(mealId: Id): Promise<void>
  setMealKind(mealId: Id, kind: Kind): Promise<MealDetail>
  /** Rename a meal and/or change its time (24-hour "18:30"; empty clears it). */
  updateMealDetails(mealId: Id, change: { name?: string; time?: string }): Promise<MealDetail>
  /** `guestIds`: contacts invited; `notComing`: people dropped from this meal. */
  setAttendees(mealId: Id, attendees: { guestIds: Id[]; notComing: Id[] }): Promise<MealDetail>
  addMenuItem(mealId: Id, course: Course, item: MenuItemInput): Promise<MealDetail>
  removeMenuItem(mealId: Id, itemId: Id): Promise<MealDetail>
  /** Check a dish off (or back on) the menu. */
  setItemDone(mealId: Id, itemId: Id, done: boolean): Promise<MealDetail>
  getSuggestions(mealId: Id, course: Course): Promise<SuggestionResult>
  /** Fills the menu with a balanced set from the top suggestions. */
  suggestMenu(mealId: Id): Promise<MealDetail>

  // Plan tab: weeks, runs and hosted meals
  /** The Sunday-to-Saturday week containing `date` (default: today in the household's time zone). */
  getWeek(date?: ISODate): Promise<PlanView>
  /** The same shape for any range up to 62 days (the month view). */
  getPlan(range: { from: ISODate; to: ISODate }): Promise<PlanView>
  /** A run (`run-2027-04-22`) or a single hosted meal (`meal-<id>`; a run's meal gives its run). */
  getHosted(key: string): Promise<HostedPage>
  getHostedMeal(mealId: Id): Promise<HostedMeal>
  /** Creates the default meal of a holy day (Seder I...) if it does not exist yet; idempotent. */
  ensureRunMeal(input: {
    runKey: string
    holyDate: ISODate
    part: 'night' | 'day'
  }): Promise<{ mealId: Id; created: boolean; hostedKey: string }>
  /** New meal in a slot; the household is in by default. Returns the meal as a hosted row. */
  createPlanMeal(input: NewMealInput): Promise<HostedMeal>
  /** Rename, retime, move to another slot or day, or mark hosted. A typed name is kept from then on. */
  updatePlanMeal(mealId: Id, patch: MealPatch): Promise<HostedMeal>
  /** Invite a household: all its members come. A guest makes the meal hosted. */
  addMealHousehold(mealId: Id, householdId: Id): Promise<HostedMeal>
  removeMealHousehold(mealId: Id, householdId: Id): Promise<HostedMeal>
  /** Tick (coming) or untick (away) one person. */
  setMealPerson(mealId: Id, personId: Id, present: boolean): Promise<HostedMeal>
  addMealDish(mealId: Id, dish: AddDishInput): Promise<HostedMeal>
  removeMealDish(mealId: Id, itemId: Id): Promise<HostedMeal>
  /** Rename a dish without a recipe, or change who is bringing it. */
  updateMealDish(mealId: Id, itemId: Id, change: UpdateDishInput): Promise<HostedMeal>
  /** To a course, before another dish of it (`beforeItemId`) or at the end. */
  moveMealDish(
    mealId: Id,
    itemId: Id,
    to: { course: string; beforeItemId?: Id },
  ): Promise<HostedMeal>
  /** Recipes that pass every attendee's constraints at this meal, and the ones that don't with why. */
  searchRecipesForMeal(
    mealId: Id,
    query: { q?: string; course?: string; limit?: number },
  ): Promise<MealRecipeSearch>
  /** A new contact household ("The Roths"), with its people and their constraints, in one request. */
  createContactHousehold(name: string, people?: NewPerson[]): Promise<Household>

  // Recipes
  searchRecipes(query: string, filters: RecipeFilters): Promise<RecipeSummary[]>
  getRecipe(recipeId: Id): Promise<Recipe>
  /** A single version with its recipe, for cooking mode. */
  getVersion(versionId: Id): Promise<{ recipe: Recipe; version: RecipeVersion }>
  getCollections(): Promise<Collection[]>
  /** Tags in use, most used first. */
  getTags(): Promise<TagCount[]>
  saveCollection(name: string, filters: RecipeFilters): Promise<Collection>
  updateCollection(id: Id, name: string, filters: RecipeFilters): Promise<Collection>
  deleteCollection(id: Id): Promise<void>
  /** Parses pasted text without saving. */
  previewImport(text: string, title?: string): Promise<ImportPreview>
  importRecipe(input: { text: string; title?: string; servings?: number }): Promise<ImportResult>
  saveVersion(versionId: Id, edit: VersionEdit): Promise<void>
  /** Forks a version into a named variation and returns the new version's id. */
  createVariation(versionId: Id, label: string, edit?: VersionEdit): Promise<Id>
  /** Deletes one variation (the recipe too, when it was the last one). */
  deleteVersion(versionId: Id): Promise<void>

  // Sharing: a recipe link is live; a saved copy is independent
  /** The recipe's public link (the same one if it is already shared). */
  shareRecipe(recipeId: Id): Promise<RecipeShare>
  stopSharing(shareId: Id): Promise<void>
  /** The signed-in user's active recipe links. */
  getRecipeShares(): Promise<RecipeShare[]>
  /** Public: no sign-in needed. The recipe as the author has it now. */
  getShared(token: string): Promise<SharedRecipe>
  /** Copies the recipe, as it is now, into the signed-in user's cookbook. */
  saveShared(token: string): Promise<{ recipeId: Id }>

  // People
  getHousehold(): Promise<Household>
  getContacts(): Promise<Household[]>
  getPerson(personId: Id): Promise<{ person: Person; household: Household }>
  addPersonNote(personId: Id, note: string): Promise<void>
  /** Removes a person who has no account. */
  deletePerson(personId: Id): Promise<void>
  /** Folds a duplicate in your household into the person who stays. */
  mergePerson(personId: Id, intoPersonId: Id): Promise<void>
  /** Deletes a contact household and everyone in it. */
  deleteContactHousehold(householdId: Id): Promise<void>
  /** In your household, in a contact household, or (with `newContactHousehold`) in a new one. */
  addPerson(
    input: NewPerson & { contactHouseholdId?: Id; newContactHousehold?: string },
  ): Promise<Person>
  /** Set a birthday (exact) or an age (estimated); null clears it. */
  setPersonBirth(personId: Id, input: { birthDate: string | null } | { age: number }): Promise<void>
  /** Whether they can eat spicy food; null goes back to not known. */
  setPersonSpicy(personId: Id, spicy: 'yes' | 'no' | null): Promise<void>
  addConstraint(personId: Id, constraint: ConstraintInput): Promise<void>
  removeConstraint(personId: Id, constraintId: Id): Promise<void>
  setPersonRules(personId: Id, rules: string[]): Promise<void>
  recordReaction(
    personId: Id,
    versionId: Id,
    /** `none` clears the person's reaction to that version. */
    reaction: 'like' | 'dislike' | 'none',
    note?: string,
  ): Promise<void>

  // Shopping, prep, pantry
  /**
   * Every meal with dishes (the next 30 days) minus use-soon stock. With `mealIds`, only those meals' amounts
   * (each line's `total` then gives the amount across every meal); manual lines are left out.
   */
  getShoppingList(mealIds?: Id[]): Promise<ShoppingLine[]>
  setShoppingChecked(lineId: Id, checked: boolean): Promise<ShoppingLine[]>
  /** The full order of the lines as shown. */
  setShoppingOrder(lineIds: Id[]): Promise<ShoppingLine[]>
  /** `sectionId`: where it is bought (remembered for the item). */
  addShoppingLine(name: string, sectionId?: Id): Promise<ShoppingLine[]>
  /** Remember the item's section from now on (null: forget it). Applies to the item, and undoes a move of the line. */
  setShoppingSection(lineId: Id, sectionId: Id | null): Promise<ShoppingLine[]>
  /** Put this line in another section for this trip only (null: back where it belongs). */
  moveShoppingLine(lineId: Id, sectionId: Id | null): Promise<ShoppingLine[]>
  /** Forget a remembered item ("carrots") so it has no section of its own. */
  forgetSectionItem(name: string): Promise<Section[]>
  /** The Siri bridge (iOS): move Reminders items onto the list. Idempotent per fingerprint. */
  importReminders(items: ReminderImportItem[]): Promise<ReminderImportResult>
  getSections(): Promise<Section[]>
  addSection(name: string): Promise<Section[]>
  renameSection(id: Id, name: string): Promise<Section[]>
  /** The sections in this order. */
  reorderSections(ids: Id[]): Promise<Section[]>
  /** Make this section the default, or (`on` false) leave the household with none. */
  setDefaultSection(id: Id, on: boolean): Promise<Section[]>
  /** Its items go to the default section, if any. */
  deleteSection(id: Id): Promise<Section[]>
  removeShoppingLine(lineId: Id): Promise<ShoppingLine[]>
  getPrepSchedule(): Promise<PrepDay[]>
  /** Tick prep tasks off (or back on) by their id (the task's stable key). */
  setPrepDone(marks: { key: Id; done: boolean }[]): Promise<void>
  getPantry(): Promise<PantryList>
  /** The use-soon list: `expires` is required unless the item is chametz. */
  addPantryItem(item: { name: string; quantity: string; expires?: ISODate }): Promise<void>
  updatePantryItem(itemId: Id, patch: { quantity?: string; expires?: ISODate }): Promise<void>
  removePantryItem(itemId: Id): Promise<void>
  /** The household's kitchen equipment. */
  getKitchen(): Promise<KitchenItem[]>
  addEquipment(e: {
    item: string
    count: number
    designation: KitchenItem['designation']
  }): Promise<void>
  updateEquipment(
    id: Id,
    patch: { item?: string; count?: number; designation?: KitchenItem['designation'] },
  ): Promise<void>
  removeEquipment(id: Id): Promise<void>

  // Cook timers in Sync Timers (`linked` false: this person doesn't have it on a phone)
  getTimers(): Promise<TimersView>
  sendTimer(op: TimerOp): Promise<TimersView>
}

// The mock (and its fixtures) is only bundled when the demo build asks for it.
export const api: TavshilApi = USE_MOCK
  ? (require('./mock') as typeof import('./mock')).mockApi
  : realApi
