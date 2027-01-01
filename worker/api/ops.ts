// The REST operations, defined once. `/api/*` (session) and `/v1/*` (API key) are both generated from this list, and
// so is the OpenAPI document: a route handler is just "validate, call the service". No logic lives here.
import { z } from 'zod'

import type { Actor, Db } from '../services/ctx'
import * as catalog from '../services/catalog'
import * as households from '../services/households'
import * as hosting from '../services/hosting'
import * as kitchen from '../services/kitchen'
import * as people from '../services/people'
import * as planning from '../services/planning'
import * as publicRecipes from '../services/publicRecipes'
import * as prep from '../services/prep'
import * as prefs from '../services/prefs'
import * as recipes from '../services/recipes'
import * as sharing from '../services/sharing'
import * as reminders from '../services/reminders'
import * as shopping from '../services/shopping'
import * as sections from '../services/sections'
import * as timers from '../services/timers'
import * as upnext from '../services/upnext'
import * as S from './schemas'

export interface OpContext {
  db: Db
  actor: Actor
  user: { id: string; name?: string | null }
  publicUrl: string
  timers?: timers.TimersBinding
}

export interface Operation {
  id: string
  method: 'get' | 'post' | 'put' | 'patch' | 'delete'
  /** Relative to `/api` or `/v1`; `:name` marks a path parameter. */
  path: string
  summary: string
  description?: string
  tag: string
  /** `read` operations work with any key; `write` ones need a read-write key. */
  scope: 'read' | 'write'
  /** Only on the session API (`/api`): account management that an API key must not do. */
  webOnly?: boolean
  /** No sign-in needed. */
  public?: boolean
  /**
   * For a public operation: if the request carries credentials they must be valid (else 401) and the actor is that
   * user; with none the operation runs anonymously (`actor.userId` is empty).
   */
  optionalAuth?: boolean
  input: z.ZodType
  /** Some operations only change data in certain cases (scaling with `saveAs`, `suggest-menu` with `apply`). */
  needsWrite?: (input: never) => boolean
  status?: number
  run(c: OpContext, input: never): Promise<unknown>
}

function op<I extends z.ZodType>(
  def: Omit<Operation, 'input' | 'run' | 'needsWrite'> & {
    needsWrite?: (input: z.output<I>) => boolean
    input: I
    run: (c: OpContext, input: z.output<I>) => Promise<unknown>
  },
): Operation {
  return def as unknown as Operation
}

const none = z.object({})
const idParam = z.object({ id: S.id })

export const operations: Operation[] = [
  // ---- Household ----
  op({
    id: 'getHousehold',
    method: 'get',
    path: '/household',
    tag: 'Household',
    scope: 'read',
    summary: 'Your household: members, persons, location and pending invites',
    input: none,
    run: (c) => households.getHousehold(c.db, c.actor),
  }),
  op({
    id: 'updateHousehold',
    method: 'patch',
    path: '/household',
    tag: 'Household',
    scope: 'write',
    summary: 'Rename the household or set its location (used for the calendar, zmanim and seasons)',
    input: z.object({
      name: z.string().min(1).max(100).optional(),
      location: S.location.optional(),
    }),
    run: (c, i) => households.updateHousehold(c.db, c.actor, i),
  }),
  op({
    id: 'createInvite',
    method: 'post',
    path: '/household/invites',
    tag: 'Household',
    scope: 'write',
    status: 201,
    summary: 'Create an invite link for a new household member',
    input: none,
    run: (c) => households.createInvite(c.db, c.actor, c.publicUrl),
  }),
  op({
    id: 'revokeInvite',
    method: 'delete',
    path: '/household/invites/:id',
    tag: 'Household',
    scope: 'write',
    summary: 'Revoke an invite link',
    input: idParam,
    run: (c, i) => households.revokeInvite(c.db, c.actor, i.id),
  }),
  op({
    id: 'leaveHousehold',
    method: 'post',
    path: '/household/leave',
    tag: 'Household',
    scope: 'write',
    webOnly: true,
    summary: 'Leave the household and start a new household of one, taking your own recipes',
    input: none,
    run: (c) => households.leaveHousehold(c.db, c.user, c.actor),
  }),
  op({
    id: 'removeMember',
    method: 'delete',
    path: '/household/members/:userId',
    tag: 'Household',
    scope: 'write',
    webOnly: true,
    summary: 'Remove a member who has an account (owner only); they keep their own recipes',
    input: z.object({ userId: S.id }),
    run: (c, i) => households.removeMember(c.db, c.actor, i.userId),
  }),
  op({
    id: 'transferOwnership',
    method: 'post',
    path: '/household/transfer',
    tag: 'Household',
    scope: 'write',
    webOnly: true,
    summary: 'Hand the household’s ownership to another member',
    input: z.object({ userId: S.id }),
    run: (c, i) => households.transferOwnership(c.db, c.actor, i.userId),
  }),
  op({
    id: 'previewInvite',
    method: 'get',
    path: '/invites/:token',
    tag: 'Household',
    scope: 'read',
    webOnly: true,
    summary: 'What an invite link opens: the household name, and who in it you may already be',
    input: z.object({ token: z.string() }),
    run: (c, i) => households.previewInvite(c.db, c.user, i.token),
  }),
  op({
    id: 'acceptInvite',
    method: 'post',
    path: '/invites/:token/accept',
    tag: 'Household',
    scope: 'write',
    webOnly: true,
    summary: 'Join the household an invite link belongs to',
    input: z.object({
      token: z.string(),
      personId: S.id
        .nullable()
        .optional()
        .describe(
          'The person already in the household who is you (from the preview): merged with you',
        ),
    }),
    run: (c, i) => households.acceptInvite(c.db, c.user, i.token, i.personId),
  }),
  op({
    id: 'getPrefs',
    method: 'get',
    path: '/prefs',
    tag: 'Household',
    scope: 'read',
    summary: 'Your display preferences (US or metric, per-category overrides)',
    input: none,
    run: (c) =>
      prefs.getPrefs(c.db, c.actor).then(({ system, overrides }) => ({ system, overrides })),
  }),
  op({
    id: 'setPrefs',
    method: 'put',
    path: '/prefs',
    tag: 'Household',
    scope: 'write',
    summary: 'Set your display preferences',
    input: z.object({
      system: z.enum(['us', 'metric']).optional(),
      overrides: z
        .record(
          z.string(),
          z.object({
            system: z.enum(['us', 'metric']).optional(),
            dimension: z.enum(['weight', 'volume']).optional(),
          }),
        )
        .optional()
        .describe(
          'Per ingredient category (flour, sugar, liquid, spice): e.g. { "flour": { "system": "metric", "dimension": "weight" } }',
        ),
    }),
    run: (c, i) => prefs.setPrefs(c.db, c.actor, i),
  }),

  // ---- People ----
  op({
    id: 'getPeople',
    method: 'get',
    path: '/people',
    tag: 'People',
    scope: 'read',
    summary:
      'Your household’s people and your contacts (ghost households), with constraints and your private notes',
    input: none,
    run: (c) => people.getPeople(c.db, c.actor),
  }),
  op({
    id: 'savePerson',
    method: 'post',
    path: '/people',
    tag: 'People',
    scope: 'write',
    status: 201,
    summary:
      'Add a person to your household or to a contact household (or create a new contact household)',
    input: z.object({
      name: z.string().min(1).max(100),
      isChild: z.boolean().optional(),
      birthDate: S.date.nullable().optional(),
      age: z.number().int().min(0).max(120).nullable().optional(),
      spicy: z.enum(['yes', 'no']).nullable().optional(),
      contactHouseholdId: S.id.optional(),
      newContactHousehold: z.string().min(1).max(100).optional(),
      constraints: z.array(S.constraintInput).max(50).optional(),
      rules: z.array(z.string()).optional(),
    }),
    run: (c, i) => people.savePerson(c.db, c.actor, i),
  }),
  op({
    id: 'getPerson',
    method: 'get',
    path: '/people/:id',
    tag: 'People',
    scope: 'read',
    summary: 'One person with constraints, rules, your notes, likes, dislikes and serving history',
    input: idParam,
    run: (c, i) => people.getPerson(c.db, c.actor, i.id),
  }),
  op({
    id: 'updatePerson',
    method: 'patch',
    path: '/people/:id',
    tag: 'People',
    scope: 'write',
    summary: 'Rename a person, set their birthday or age, or rename their contact household',
    input: idParam.extend({
      name: z.string().min(1).max(100).optional(),
      isChild: z.boolean().optional(),
      birthDate: S.date.nullable().optional(),
      age: z.number().int().min(0).max(120).nullable().optional(),
      spicy: z.enum(['yes', 'no']).nullable().optional(),
      renameHousehold: z.string().min(1).max(100).optional(),
    }),
    run: (c, i) => people.savePerson(c.db, c.actor, i),
  }),
  op({
    id: 'deletePerson',
    method: 'delete',
    path: '/people/:id',
    tag: 'People',
    scope: 'write',
    summary: 'Remove a person (not a signed-in member)',
    input: idParam,
    run: (c, i) => people.deletePerson(c.db, c.actor, i.id),
  }),
  op({
    id: 'mergePerson',
    method: 'post',
    path: '/people/:id/merge',
    tag: 'People',
    scope: 'write',
    summary: 'Merge a duplicate person in your household into another; returns the one that stays',
    description:
      'Meals, constraints, rules, notes, likes and serving history move to `intoPersonId`, and this person is removed. A person with an account can only be the one that stays. Cannot be undone.',
    input: idParam.extend({ intoPersonId: S.id }),
    run: (c, i) => people.mergePeople(c.db, c.actor, i.id, i.intoPersonId),
  }),
  op({
    id: 'createContact',
    method: 'post',
    path: '/contacts',
    tag: 'People',
    scope: 'write',
    status: 201,
    summary: 'Create a contact household, with its people and their constraints if given',
    description:
      'Everything is checked before anything is saved. Add more members later with POST /people (contactHouseholdId).',
    input: z.object({
      name: z.string().min(1).max(100),
      people: z
        .array(
          z.object({
            name: z.string().min(1).max(100),
            isChild: z.boolean().optional(),
            birthDate: S.date.nullable().optional(),
            age: z.number().int().min(0).max(120).nullable().optional(),
            spicy: z.enum(['yes', 'no']).nullable().optional(),
            constraints: z.array(S.constraintInput).max(50).optional(),
            rules: z.array(z.string()).optional(),
          }),
        )
        .max(30)
        .optional(),
    }),
    run: (c, i) => people.createContactHousehold(c.db, c.actor, i.name, i.people),
  }),
  op({
    id: 'deleteContact',
    method: 'delete',
    path: '/contacts/:id',
    tag: 'People',
    scope: 'write',
    summary: 'Remove a contact household and its people',
    input: idParam,
    run: (c, i) => people.deleteContactHousehold(c.db, c.actor, i.id),
  }),
  op({
    id: 'setConstraints',
    method: 'put',
    path: '/people/:id/constraints',
    tag: 'People',
    scope: 'write',
    summary: 'Replace, add or remove a person’s constraints and opt-in rules',
    description:
      'For a contact this writes your private layer (never visible to the real person). `set` replaces everything you have entered; `add` and `removeIds` change individual constraints; `rules` replaces the opt-in rules (no_fish_dairy, no_fish_meat, no_parve_from_dairy_at_meat, no_parve_from_meat_at_dairy, pesach_equipment_only).',
    input: idParam.extend({
      set: z.array(S.constraintInput).optional(),
      add: z.array(S.constraintInput).optional(),
      removeIds: z.array(S.id).optional(),
      rules: z.array(z.string()).optional(),
    }),
    run: (c, i) => people.setConstraints(c.db, c.actor, { ...i, personId: i.id }),
  }),
  op({
    id: 'addNote',
    method: 'post',
    path: '/people/:id/notes',
    tag: 'People',
    scope: 'write',
    status: 201,
    summary: 'Add a private note about a person (visible to your household only)',
    input: idParam.extend({ text: z.string().min(1).max(2000) }),
    run: (c, i) => people.addNote(c.db, c.actor, i.id, i.text),
  }),
  op({
    id: 'deleteNote',
    method: 'delete',
    path: '/notes/:id',
    tag: 'People',
    scope: 'write',
    summary: 'Delete a note',
    input: idParam,
    run: (c, i) => people.deleteNote(c.db, c.actor, i.id),
  }),
  op({
    id: 'recordReaction',
    method: 'post',
    path: '/people/:id/reactions',
    tag: 'People',
    scope: 'write',
    status: 201,
    summary: 'Record that a person liked or disliked a recipe version',
    input: idParam.extend({
      versionId: S.id,
      reaction: z.enum(['like', 'dislike']),
      note: z.string().max(500).optional(),
    }),
    run: (c, i) =>
      people.recordReaction(c.db, c.actor, {
        personId: i.id,
        versionId: i.versionId,
        reaction: i.reaction,
        note: i.note,
      }),
  }),
  op({
    id: 'linkContact',
    method: 'post',
    path: '/people/:id/link',
    tag: 'People',
    scope: 'write',
    summary: 'Link a contact to a real user’s profile (from their profile share link)',
    input: idParam.extend({
      profileToken: z.string().min(8),
      mode: z.enum(['merge', 'overwrite']),
    }),
    run: (c, i) =>
      people.linkContact(c.db, c.actor, {
        ghostPersonId: i.id,
        profileToken: i.profileToken,
        mode: i.mode,
      }),
  }),
  op({
    id: 'unlinkContact',
    method: 'delete',
    path: '/people/:id/link',
    tag: 'People',
    scope: 'write',
    summary: 'Unlink a contact; your private layer stays',
    input: idParam,
    run: (c, i) => people.unlinkContact(c.db, c.actor, i.id),
  }),

  // ---- Recipes ----
  op({
    id: 'searchRecipes',
    method: 'get',
    path: '/recipes',
    tag: 'Recipes',
    scope: 'read',
    summary: 'Search your recipes: full text plus filters',
    input: S.searchInput,
    run: (c, i) => recipes.searchRecipes(c.db, c.actor, i),
  }),
  op({
    id: 'saveRecipe',
    method: 'post',
    path: '/recipes',
    tag: 'Recipes',
    scope: 'write',
    status: 201,
    summary: 'Create a recipe with its first version, or a new version of a recipe (recipeId)',
    input: S.saveRecipeInput.omit({ versionId: true }),
    run: (c, i) => recipes.saveRecipe(c.db, c.actor, i),
  }),
  op({
    id: 'importRecipe',
    method: 'post',
    path: '/recipes/import',
    tag: 'Recipes',
    scope: 'write',
    status: 201,
    summary:
      'Import a recipe from forgiving input: a title, ingredient lines as written, steps (or one pasted blob)',
    input: z.object({
      title: z.string().optional(),
      text: z.string().max(50000).optional().describe('Everything pasted, if not split yet'),
      ingredients: z
        .union([z.string(), z.array(z.union([z.string(), S.ingredientInput]))])
        .optional(),
      steps: z.union([z.string(), z.array(S.stepInput)]).optional(),
      servings: z.number().int().positive().optional(),
      description: z.string().optional(),
      sourceLinks: z
        .array(z.object({ url: z.string().url(), label: z.string().optional() }))
        .optional(),
      course: z.string().optional(),
      form: z.string().optional(),
      category: S.kashrut.optional(),
      difficulty: S.difficulty.optional(),
      activeMinutes: z.number().int().optional(),
      totalMinutes: z.number().int().optional(),
      nutrition: S.nutritionInput,
      tags: S.versionFields.tags,
      ingredientData: z
        .record(z.string(), S.ingredientMeta)
        .optional()
        .describe('Catalog data per new ingredient name'),
      dryRun: z.boolean().optional(),
    }),
    run: (c, i) => recipes.importRecipe(c.db, c.actor, i),
  }),
  op({
    id: 'getRecipe',
    method: 'get',
    path: '/recipes/:id',
    tag: 'Recipes',
    scope: 'read',
    summary:
      'A recipe with all its versions; `activity=true` adds each version’s edit history and your household’s reactions',
    input: idParam.extend({ activity: S.bool.optional() }),
    run: (c, i) => recipes.getRecipe(c.db, c.actor, i.id, { activity: i.activity }),
  }),
  op({
    id: 'getVersion',
    method: 'get',
    path: '/versions/:id',
    tag: 'Recipes',
    scope: 'read',
    summary: 'One version in full (for cooking mode too)',
    input: idParam,
    run: (c, i) => recipes.getVersion(c.db, c.actor, i.id),
  }),
  op({
    id: 'updateVersion',
    method: 'put',
    path: '/versions/:id',
    tag: 'Recipes',
    scope: 'write',
    summary: 'Edit a version in place (every edit is kept in its history)',
    input: idParam.extend({ ...S.versionFields, recipeTitle: z.string().max(200).optional() }),
    run: (c, i) => recipes.saveRecipe(c.db, c.actor, { ...i, versionId: i.id }),
  }),
  op({
    id: 'deleteVersion',
    method: 'delete',
    path: '/versions/:id',
    tag: 'Recipes',
    scope: 'write',
    summary: 'Delete a version (and the recipe, if it was the last one)',
    input: idParam,
    run: (c, i) => recipes.deleteVersion(c.db, c.actor, i.id),
  }),
  op({
    id: 'saveVariation',
    method: 'post',
    path: '/versions/:id/variations',
    tag: 'Recipes',
    scope: 'write',
    status: 201,
    summary: 'Fork a version into a named variation, with changes',
    input: idParam.extend({ ...S.versionFields, title: z.string().min(1).max(200) }),
    run: (c, i) =>
      recipes.saveVariation(c.db, c.actor, { ...i, fromVersionId: i.id, title: i.title }),
  }),
  op({
    id: 'scaleRecipe',
    method: 'post',
    path: '/versions/:id/scale',
    tag: 'Recipes',
    scope: 'read',
    needsWrite: (i: { saveAs?: string }) => !!i.saveAs,
    summary: 'Scale a version (deterministic, with warnings); saveAs stores it as a new version',
    description: 'Read-only unless `saveAs` is given.',
    input: idParam.extend({
      factor: z.number().positive().optional(),
      toServings: z.number().int().positive().optional(),
      pan: z.union([z.string(), z.boolean()]).optional(),
      cookTimeMinutes: z.number().optional(),
      saveAs: z.string().optional(),
    }),
    run: (c, i) => recipes.scaleRecipe(c.db, c.actor, { ...i, versionId: i.id }),
  }),
  op({
    id: 'getRecipeHistory',
    method: 'get',
    path: '/versions/:id/history',
    tag: 'Recipes',
    scope: 'read',
    summary: 'The edit history of a version',
    input: idParam,
    run: (c, i) => recipes.getRecipeHistory(c.db, c.actor, i.id),
  }),
  op({
    id: 'getVersionReactions',
    method: 'get',
    path: '/versions/:id/reactions',
    tag: 'Recipes',
    scope: 'read',
    summary:
      'Who liked or disliked a version (as your household recorded it), and when it was last served',
    input: idParam,
    run: (c, i) => recipes.getVersionReactions(c.db, c.actor, i.id),
  }),
  op({
    id: 'setVersionReaction',
    method: 'put',
    path: '/versions/:id/reactions',
    tag: 'Recipes',
    scope: 'write',
    summary: 'Set or clear a person’s reaction to a version (reaction none clears it)',
    input: idParam.extend({
      personId: S.id,
      reaction: z.enum(['like', 'dislike', 'none']),
      note: z.string().max(500).optional(),
    }),
    run: (c, i) =>
      recipes.setVersionReaction(c.db, c.actor, i.id, {
        personId: i.personId,
        reaction: i.reaction,
        note: i.note,
      }),
  }),
  op({
    id: 'setVersionFit',
    method: 'put',
    path: '/versions/:id/dimensions',
    tag: 'Recipes',
    scope: 'write',
    summary: 'Set how well a version suits a dimension (fit null clears it)',
    input: idParam.extend({ dimension: z.string(), fit: S.fit.nullable() }),
    run: (c, i) => recipes.setRecipeFit(c.db, c.actor, i.id, i.dimension, i.fit),
  }),
  op({
    id: 'listCollections',
    method: 'get',
    path: '/collections',
    tag: 'Recipes',
    scope: 'read',
    summary: 'Saved recipe filters',
    input: none,
    run: (c) => recipes.listCollections(c.db, c.actor),
  }),
  op({
    id: 'saveCollection',
    method: 'post',
    path: '/collections',
    tag: 'Recipes',
    scope: 'write',
    status: 201,
    summary: 'Save a recipe filter as a collection',
    input: z.object({
      name: z.string().min(1).max(100),
      filters: S.searchInput.omit({ limit: true, offset: true, collectionId: true }),
    }),
    run: (c, i) =>
      recipes.saveCollection(c.db, c.actor, { name: i.name, filters: i.filters as never }),
  }),
  op({
    id: 'updateCollection',
    method: 'put',
    path: '/collections/:id',
    tag: 'Recipes',
    scope: 'write',
    summary: 'Rename or change a collection',
    input: idParam.extend({
      name: z.string().min(1).max(100),
      filters: S.searchInput.omit({ limit: true, offset: true, collectionId: true }),
    }),
    run: (c, i) =>
      recipes.saveCollection(c.db, c.actor, {
        id: i.id,
        name: i.name,
        filters: i.filters as never,
      }),
  }),
  op({
    id: 'deleteCollection',
    method: 'delete',
    path: '/collections/:id',
    tag: 'Recipes',
    scope: 'write',
    summary: 'Delete a collection',
    input: idParam,
    run: (c, i) => recipes.deleteCollection(c.db, c.actor, i.id),
  }),

  // ---- Catalog ----
  op({
    id: 'listIngredients',
    method: 'get',
    path: '/ingredients',
    tag: 'Catalog',
    scope: 'read',
    summary: 'The ingredient catalog (search by name)',
    input: z.object({ q: z.string().optional() }),
    run: (c, i) => catalog.listIngredients(c.db, c.actor, i.q),
  }),
  op({
    id: 'updateIngredient',
    method: 'patch',
    path: '/ingredients/:id',
    tag: 'Catalog',
    scope: 'write',
    summary: 'Correct an ingredient’s category, allergens, flags, aliases, density or staple flag',
    input: idParam.extend({
      ...S.ingredientMeta.shape,
      rename: z.string().optional(),
      source: S.source.optional(),
    }),
    run: (c, i) =>
      catalog.updateIngredient(c.db, c.actor, {
        id: i.id,
        rename: i.rename,
        source: i.source,
        meta: {
          category: i.category,
          aliases: i.aliases,
          allergens: i.allergens,
          flags: i.flags,
          densityGPerMl: i.densityGPerMl,
          gramsPerPiece: i.gramsPerPiece,
          staple: i.staple,
        },
      }),
  }),
  op({
    id: 'listTags',
    method: 'get',
    path: '/tags',
    tag: 'Recipes',
    scope: 'read',
    summary: 'Tags used on your recipes, with how many recipes use each',
    input: none,
    run: (c) => recipes.listTags(c.db, c.actor),
  }),
  op({
    id: 'listDimensions',
    method: 'get',
    path: '/dimensions',
    tag: 'Catalog',
    scope: 'read',
    summary: 'Occasion dimensions: the built-ins and your own',
    input: none,
    run: (c) => catalog.listDimensions(c.db, c.actor),
  }),
  op({
    id: 'createDimension',
    method: 'post',
    path: '/dimensions',
    tag: 'Catalog',
    scope: 'write',
    status: 201,
    summary: 'Add a dimension of your own ("make-ahead for sheva brachot")',
    input: z.object({ name: z.string().min(1).max(60) }),
    run: (c, i) => catalog.createDimension(c.db, c.actor, i.name),
  }),
  op({
    id: 'renameDimension',
    method: 'patch',
    path: '/dimensions/:id',
    tag: 'Catalog',
    scope: 'write',
    summary: 'Rename one of your dimensions',
    input: idParam.extend({ name: z.string().min(1).max(60) }),
    run: (c, i) => catalog.renameDimension(c.db, c.actor, i.id, i.name),
  }),
  op({
    id: 'deleteDimension',
    method: 'delete',
    path: '/dimensions/:id',
    tag: 'Catalog',
    scope: 'write',
    summary: 'Delete one of your dimensions',
    input: idParam,
    run: (c, i) => catalog.deleteDimension(c.db, c.actor, i.id),
  }),

  // ---- Planning ----
  op({
    id: 'getUpcoming',
    method: 'get',
    path: '/upcoming',
    tag: 'Planning',
    scope: 'read',
    summary: 'The coming Shabbatot and Yom Tovim as occasions, with the meals planned for them',
    input: z.object({ days: S.int.optional() }),
    run: (c, i) => planning.getUpcoming(c.db, c.actor, i),
  }),
  op({
    id: 'getCalendar',
    method: 'get',
    path: '/calendar',
    tag: 'Planning',
    scope: 'read',
    summary:
      'Days with Hebrew dates, parsha, holidays (Jewish or civil), candle lighting, the household’s meals and each day’s cooking tasks',
    input: z.object({
      from: S.date.optional(),
      to: S.date.optional(),
      days: S.int.optional(),
    }),
    run: (c, i) => planning.getCalendar(c.db, c.actor, i),
  }),
  op({
    id: 'getWeek',
    method: 'get',
    path: '/week',
    tag: 'Planning',
    scope: 'read',
    summary:
      'The Sunday-to-Saturday week containing a date (default today): each day with its weekday meals, and the runs of Shabbat and Yom Tov that touch it with their meals',
    input: z.object({ date: S.date.optional() }),
    run: (c, i) => hosting.getWeek(c.db, c.actor, i),
  }),
  op({
    id: 'getUpNext',
    method: 'get',
    path: '/up-next',
    tag: 'Planning',
    scope: 'read',
    summary:
      'The next meal the household cooks (not one where you are guests, with at least one dish, not over yet), or null',
    description:
      'Looks two weeks ahead in the household’s own time zone. `meal` has its id, date, time (minutes past midnight or null), timeText, label, title (the main dish, else the meal’s name), mainDish, startAt (when prep starts that day) and people (headcount). `prep` is today’s prep for the home-screen widget: `left` and up to ten `tasks` (key, start in minutes past midnight, text, sub, done, versionId for cooking mode), not-done first.',
    input: none,
    run: (c) => upnext.getUpNext(c.db, c.actor),
  }),
  op({
    id: 'getPlan',
    method: 'get',
    path: '/plan',
    tag: 'Planning',
    scope: 'read',
    summary: 'The same as /week for any range of up to 62 days (the month view)',
    input: z.object({ from: S.date, to: S.date }),
    run: (c, i) => hosting.getPlan(c.db, c.actor, i),
  }),
  op({
    id: 'getHosted',
    method: 'get',
    path: '/hosted/:key',
    tag: 'Planning',
    scope: 'read',
    summary:
      'The hosted page of a run of Shabbat / Yom Tov days (run-YYYY-MM-DD) or a single hosted meal (meal-ID): holy days, meals, courses, dishes, guests by household and what to fix',
    input: z.object({ key: z.string().min(1).max(80) }),
    run: (c, i) => hosting.getHosted(c.db, c.actor, i.key),
  }),
  op({
    id: 'ensureRunMeal',
    method: 'post',
    path: '/hosted/ensure-meal',
    tag: 'Planning',
    scope: 'write',
    summary:
      'The default meal of a holy day (Seder I, Leil Shabbat, Shabbat day, ...), created if it does not exist yet',
    input: z.object({
      runKey: z.string().min(1).max(80),
      holyDate: S.date,
      part: z.enum(['night', 'day']),
    }),
    run: (c, i) => hosting.ensureRunMeal(c.db, c.actor, i),
  }),
  op({
    id: 'getHostedMeal',
    method: 'get',
    path: '/meals/:id/hosted',
    tag: 'Planning',
    scope: 'read',
    summary:
      'One meal as a hosted-page row: menu by course, households with members present or away, headcount, problems',
    input: idParam,
    run: (c, i) => hosting.getHostedMeal(c.db, c.actor, i.id),
  }),
  op({
    id: 'addMealHousehold',
    method: 'post',
    path: '/meals/:id/households',
    tag: 'Planning',
    scope: 'write',
    summary: 'Invite a household to a meal: all its members come. A guest makes the meal hosted',
    input: idParam.extend({ householdId: S.id }),
    run: (c, i) => hosting.addHouseholdToMeal(c.db, c.actor, i.id, i.householdId),
  }),
  op({
    id: 'removeMealHousehold',
    method: 'delete',
    path: '/meals/:id/households/:householdId',
    tag: 'Planning',
    scope: 'write',
    summary: 'Take a guest household off a meal (the meal stays hosted)',
    input: idParam.extend({ householdId: S.id }),
    run: (c, i) => hosting.removeHouseholdFromMeal(c.db, c.actor, i.id, i.householdId),
  }),
  op({
    id: 'setMealPerson',
    method: 'put',
    path: '/meals/:id/people/:personId',
    tag: 'Planning',
    scope: 'write',
    summary: 'Tick or untick a person on a meal (present: true is coming)',
    input: idParam.extend({ personId: S.id, present: S.bool }),
    run: (c, i) => hosting.setMemberPresent(c.db, c.actor, i.id, i.personId, i.present),
  }),
  op({
    id: 'addMealDish',
    method: 'post',
    path: '/meals/:id/dishes',
    tag: 'Planning',
    scope: 'write',
    status: 201,
    summary:
      'Add a dish to a course: a recipe version (versionId) or a dish without a recipe (description)',
    input: idParam.extend({
      course: z.string().min(1).max(40),
      versionId: S.id.optional(),
      scale: z.number().positive().optional(),
      servings: z.number().int().positive().optional(),
      description: z.string().min(1).max(200).optional(),
      kashrut: S.kashrut.optional(),
      broughtBy: z.string().min(1).max(100).optional(),
    }),
    run: (c, { id, ...rest }) => hosting.addDish(c.db, c.actor, id, rest),
  }),
  op({
    id: 'removeMealDish',
    method: 'delete',
    path: '/meals/:id/dishes/:itemId',
    tag: 'Planning',
    scope: 'write',
    summary: 'Take a dish off a meal',
    input: idParam.extend({ itemId: S.id }),
    run: (c, i) => hosting.removeDish(c.db, c.actor, i.id, i.itemId),
  }),
  op({
    id: 'updateMealDish',
    method: 'patch',
    path: '/meals/:id/dishes/:itemId',
    tag: 'Planning',
    scope: 'write',
    summary:
      'Edit a dish without a recipe or one a guest brings: its title (description), who is bringing it (broughtBy; null clears) and its kind',
    input: idParam.extend({
      itemId: S.id,
      description: z.string().min(1).max(200).optional(),
      broughtBy: z.string().min(1).max(100).nullable().optional(),
      kashrut: S.kashrut.nullable().optional(),
    }),
    run: (c, { id, itemId, ...rest }) => hosting.updateDish(c.db, c.actor, id, itemId, rest),
  }),
  op({
    id: 'moveMealDish',
    method: 'post',
    path: '/meals/:id/dishes/:itemId/move',
    tag: 'Planning',
    scope: 'write',
    summary: 'Move a dish to a course, before another dish (beforeItemId) or at the end',
    input: idParam.extend({
      itemId: S.id,
      course: z.string().min(1).max(40),
      beforeItemId: S.id.optional(),
    }),
    run: (c, i) =>
      hosting.moveDish(c.db, c.actor, i.id, i.itemId, {
        course: i.course,
        beforeItemId: i.beforeItemId,
      }),
  }),
  op({
    id: 'searchMealRecipes',
    method: 'get',
    path: '/meals/:id/recipes',
    tag: 'Planning',
    scope: 'read',
    summary:
      'Recipes (matching q) that pass every attendee’s constraints at this meal, and the ones that do not, with why. Plain code, no AI',
    input: idParam.extend({
      q: z.string().optional(),
      course: z.string().optional(),
      limit: S.int.optional(),
      ...S.nutritionSearchFields,
    }),
    run: (c, { id, ...rest }) => hosting.searchRecipesForMeal(c.db, c.actor, id, rest),
  }),
  op({
    id: 'createMeal',
    method: 'post',
    path: '/meals',
    tag: 'Planning',
    scope: 'write',
    status: 201,
    summary:
      'Create a meal on any date and slot (the household is in by default). Name optional; hosted or with guest households makes it a hosted meal',
    input: S.createMealInput,
    run: (c, i) => planning.createMeal(c.db, c.actor, i as never),
  }),
  op({
    id: 'acceptMeals',
    method: 'post',
    path: '/meals/accept',
    tag: 'Planning',
    scope: 'write',
    summary: 'Deprecated, does nothing: meals no longer need accepting',
    description:
      'Kept for one release so older app builds keep working. Every meal with dishes counts for shopping, prep and use-soon holds as soon as it has them. Answers with the given meals as accepted and none blocked.',
    input: z.object({
      mealIds: z.array(S.id).optional(),
      date: S.date.optional(),
      from: S.date.optional(),
      to: S.date.optional(),
      force: z.boolean().optional(),
    }),
    run: (c, i) => planning.legacyAcceptMeals(c.db, c.actor, i),
  }),
  op({
    id: 'reopenMeals',
    method: 'post',
    path: '/meals/reopen',
    tag: 'Planning',
    scope: 'write',
    summary: 'Deprecated, does nothing: meals no longer need accepting',
    description: 'Kept for one release so older app builds keep working.',
    input: z.object({ mealIds: z.array(S.id).min(1) }),
    run: (c, i) => planning.legacyReopenMeals(c.db, c.actor, i.mealIds),
  }),
  op({
    id: 'getMeal',
    method: 'get',
    path: '/meals/:id',
    tag: 'Planning',
    scope: 'read',
    summary: 'A meal with its people, items, dining brief and review',
    input: idParam,
    run: (c, i) => planning.getMeal(c.db, c.actor, i.id),
  }),
  op({
    id: 'updateMeal',
    method: 'patch',
    path: '/meals/:id',
    tag: 'Planning',
    scope: 'write',
    summary:
      'Change a meal: name, date, slot, time, kind, hosted, who is coming, and its items (add, remove, reorder, brought dishes)',
    input: idParam.merge(S.updateMealInput),
    run: (c, { id, ...rest }) => planning.updateMeal(c.db, c.actor, id, rest as never),
  }),
  op({
    id: 'deleteMeal',
    method: 'delete',
    path: '/meals/:id',
    tag: 'Planning',
    scope: 'write',
    summary: 'Delete a meal',
    input: idParam,
    run: (c, i) => planning.deleteMeal(c.db, c.actor, i.id),
  }),
  op({
    id: 'getMealBrief',
    method: 'get',
    path: '/meals/:id/brief',
    tag: 'Planning',
    scope: 'read',
    summary:
      'The dining brief for a meal: constraints, hard exclusions, eat-around notes, meal-level issues, sourcing',
    input: idParam,
    run: (c, i) => planning.getDiningBrief(c.db, c.actor, { mealId: i.id }),
  }),
  op({
    id: 'getDiningBrief',
    method: 'get',
    path: '/dining-brief',
    tag: 'Planning',
    scope: 'read',
    summary: 'A dining brief for a date and a set of people, before any meal exists',
    input: z.object({
      date: S.date,
      personIds: S.ids,
      time: S.time.optional(),
      mealKind: S.kashrut.optional(),
      versionIds: S.ids.optional(),
      candidateVersionIds: S.ids.optional(),
    }),
    run: (c, i) => planning.getDiningBrief(c.db, c.actor, i as never),
  }),
  op({
    id: 'getSuggestions',
    method: 'get',
    path: '/meals/:id/suggestions',
    tag: 'Planning',
    scope: 'read',
    summary:
      'Ranked dishes for a meal and course, with reasons; dishes that do not fit are listed as hidden, with why',
    input: idParam.extend({ course: z.string().optional(), limit: S.int.optional() }),
    run: (c, i) =>
      planning.getSuggestions(c.db, c.actor, { mealId: i.id, course: i.course, limit: i.limit }),
  }),
  op({
    id: 'suggestMenu',
    method: 'post',
    path: '/meals/:id/suggest-menu',
    tag: 'Planning',
    scope: 'read',
    needsWrite: (i: { apply?: boolean }) => !!i.apply,
    summary: 'Propose a balanced menu from the top suggestions; apply: true fills the meal with it',
    input: idParam.extend({
      plan: S.coursePlan,
      apply: z.boolean().optional(),
      maxHard: z.number().int().optional(),
    }),
    run: (c, i) =>
      planning.suggestMenuForMeal(c.db, c.actor, {
        mealId: i.id,
        plan: i.plan,
        apply: i.apply,
        maxHard: i.maxHard,
      }),
  }),
  op({
    id: 'getMenu',
    method: 'get',
    path: '/menu',
    tag: 'Planning',
    scope: 'read',
    summary: '"What’s for dinner?": the menus over a date or range',
    input: z.object({
      date: S.date.optional(),
      from: S.date.optional(),
      to: S.date.optional(),
    }),
    run: (c, i) => planning.getMenu(c.db, c.actor, i),
  }),
  op({
    id: 'getPrepSchedule',
    method: 'get',
    path: '/prep',
    tag: 'Planning',
    scope: 'read',
    summary:
      'The prep schedule for every meal with dishes: a per-day task list worked back from each meal’s time, with done marks',
    description:
      'Each task carries a stable key, its meal (id, label, serve time), dish, recipe and version, whether its times were guessed, and whether it is done. A day on which Shabbat or Yom Tov begins carries `rest` (hands-on cooking cut-off, candle lighting, when it ends). `mealIds` (comma-separated) limits it to those meals.',
    input: z.object({
      from: S.date.optional(),
      to: S.date.optional(),
      days: z.coerce
        .number()
        .int()
        .min(1)
        .max(92)
        .optional()
        .describe('How many days from `from`, without `to` (14)'),
      mealIds: S.ids.optional(),
    }),
    run: (c, i) => prep.getPrepSchedule(c.db, c.actor, i),
  }),
  op({
    id: 'setPrepDone',
    method: 'post',
    path: '/prep/done',
    tag: 'Planning',
    scope: 'write',
    summary: 'Tick prep tasks off (or back on) by their key from the prep schedule',
    input: z.object({
      marks: z.array(z.object({ key: z.string().min(1).max(300), done: z.boolean() })).min(1),
    }),
    run: (c, i) => prep.setPrepDone(c.db, c.actor, i),
  }),

  // ---- Shopping ----
  op({
    id: 'getShoppingList',
    method: 'get',
    path: '/shopping',
    tag: 'Shopping',
    scope: 'read',
    summary:
      'The shopping list: totals for every meal with dishes minus unexpired use-soon items, with order and checked state',
    description:
      'Each line lists the meals and dishes that need it with each meal’s amount, `buyBy` (the earliest date it is needed) and `staple`. `mealIds` (comma-separated) gives only those meals’ amounts, with `total` across every meal when others need it too; manual lines are left out of a filtered list.',
    input: z.object({
      from: S.date.optional(),
      to: S.date.optional(),
      mealIds: S.ids.optional(),
      sectionId: S.sectionRef.optional(),
    }),
    run: (c, i) => shopping.getShoppingList(c.db, c.actor, i),
  }),
  op({
    id: 'updateShoppingList',
    method: 'patch',
    path: '/shopping',
    tag: 'Shopping',
    scope: 'write',
    summary:
      'Check lines off, reorder them, add manual lines or notes, or set where an item is bought',
    description:
      'A manual line that names a catalog ingredient merges with that ingredient’s planned line; adding what an unchecked line already says changes nothing. `addManual[].section` and `assign` remember the section per item (by ingredient, else by name), so it holds for planned and typed lines alike. `move` puts one line in another section for this trip only, leaving the remembered section alone.',
    input: S.shoppingUpdateInput.extend({
      reply: z
        .enum(['list', 'none'])
        .optional()
        .describe('`none` answers `{ ok: true }` instead of the whole list, which is much quicker'),
    }),
    run: async (c, { reply, ...i }) => {
      if (reply !== 'none') return shopping.updateShoppingList(c.db, c.actor, i)
      await shopping.applyShoppingUpdate(c.db, c.actor, i)
      return { ok: true }
    },
  }),

  op({
    id: 'importReminders',
    method: 'post',
    path: '/shopping/reminders',
    tag: 'Shopping',
    scope: 'write',
    summary: 'Import Apple Reminders items (the Siri bridge) onto the shopping list',
    description:
      'A device integration, not for AI use (no MCP tool). Each item is identified by a `fingerprint` (normalized title + creation time) that every device computes alike. An unknown open reminder is added through the same path as `addManual` and recorded; a known one is never imported again. A reminder completed in Reminders ticks its line; `checked` lists open reminders whose line is ticked in Tavshil. Answers per fingerprint with `imported`, `known` or `ignored` (unknown and already completed), plus the shopping list.',
    input: S.reminderImportInput,
    run: (c, i) => reminders.importReminders(c.db, c.actor, i),
  }),

  // ---- Sections ----
  op({
    id: 'listSections',
    method: 'get',
    path: '/sections',
    tag: 'Shopping',
    scope: 'read',
    summary:
      'The sections of the shopping list (stores or aisles), in order, with the items remembered for each; at most one is the default',
    input: none,
    run: async (c) => ({ sections: await sections.listSectionsWithItems(c.db, c.actor) }),
  }),
  op({
    id: 'createSection',
    method: 'post',
    path: '/sections',
    tag: 'Shopping',
    scope: 'write',
    status: 201,
    summary: 'Add a section (a store or an aisle)',
    input: z.object({ name: z.string().min(1).max(100), default: z.boolean().optional() }),
    run: (c, i) => sections.createSection(c.db, c.actor, i),
  }),
  op({
    id: 'setUpSections',
    method: 'put',
    path: '/sections',
    tag: 'Shopping',
    scope: 'write',
    summary:
      'Set up sections in one go: creates the missing ones (matched by name) and puts them in this order',
    input: z.object({
      sections: z
        .array(z.object({ name: z.string().min(1).max(100), default: z.boolean().optional() }))
        .min(1)
        .max(30),
    }),
    run: async (c, i) => ({ sections: await sections.setUpSections(c.db, c.actor, i.sections) }),
  }),
  op({
    id: 'reorderSections',
    method: 'post',
    path: '/sections/order',
    tag: 'Shopping',
    scope: 'write',
    summary: 'Put the sections in this order (ids or names)',
    input: z.object({ order: z.array(S.sectionRef).min(1).max(30) }),
    run: async (c, i) => ({ sections: await sections.reorderSections(c.db, c.actor, i.order) }),
  }),
  op({
    id: 'updateSection',
    method: 'patch',
    path: '/sections/:id',
    tag: 'Shopping',
    scope: 'write',
    summary: 'Rename a section, or make it the default (false: no default)',
    input: z.object({
      id: S.sectionRef,
      name: z.string().min(1).max(100).optional(),
      default: z.boolean().optional(),
    }),
    run: async (c, i) => {
      if (i.name) await sections.renameSection(c.db, c.actor, i.id, i.name)
      if (i.default === true) await sections.setDefaultSection(c.db, c.actor, i.id)
      if (i.default === false) {
        const s = await sections.findSection(c.db, c.actor, i.id)
        if (s.isDefault) await sections.setDefaultSection(c.db, c.actor, null)
      }
      return { sections: await sections.listSectionsWithItems(c.db, c.actor) }
    },
  }),
  op({
    id: 'deleteSection',
    method: 'delete',
    path: '/sections/:id',
    tag: 'Shopping',
    scope: 'write',
    summary: 'Delete a section; its items go to the default section, if any',
    input: z.object({ id: S.sectionRef }),
    run: (c, i) => sections.deleteSection(c.db, c.actor, i.id),
  }),

  // ---- Kitchen ----
  op({
    id: 'getPantry',
    method: 'get',
    path: '/pantry',
    tag: 'Kitchen',
    scope: 'read',
    summary:
      'Use soon: perishables to use up, soonest first, with holds for planned menus and the chametz cutoff',
    input: none,
    run: (c) => kitchen.listPantry(c.db, c.actor),
  }),
  op({
    id: 'addPantryItem',
    method: 'post',
    path: '/pantry',
    tag: 'Kitchen',
    scope: 'write',
    status: 201,
    summary: 'Add something to use soon (needs a use-by date unless it is chametz)',
    input: z.object({
      name: z.string().min(1),
      quantity: z
        .union([z.string(), z.number()])
        .optional()
        .describe('"2 cups", "500 g" or a number in `unit`'),
      unit: z.string().optional(),
      location: z.string().nullable().optional(),
      expiresOn: S.date.nullable().optional(),
      ingredient: S.ingredientMeta.optional(),
    }),
    run: (c, i) => kitchen.addPantryItem(c.db, c.actor, i),
  }),
  op({
    id: 'updatePantryItem',
    method: 'patch',
    path: '/pantry/:id',
    tag: 'Kitchen',
    scope: 'write',
    summary: 'Change a use-soon item’s quantity or use-by date',
    input: idParam.extend({
      quantity: z.union([z.string(), z.number()]).optional(),
      unit: z.string().optional(),
      location: z.string().nullable().optional(),
      expiresOn: S.date.nullable().optional(),
    }),
    run: (c, { id, ...rest }) => kitchen.updatePantryItem(c.db, c.actor, id, rest),
  }),
  op({
    id: 'removePantryItem',
    method: 'delete',
    path: '/pantry/:id',
    tag: 'Kitchen',
    scope: 'write',
    summary: 'Remove a use-soon item',
    input: idParam,
    run: (c, i) => kitchen.removePantryItem(c.db, c.actor, i.id),
  }),
  op({
    id: 'applyPantryChanges',
    method: 'post',
    path: '/pantry/changes',
    tag: 'Kitchen',
    scope: 'write',
    summary: 'Several use-soon edits at once: add, set, use or remove',
    input: z.object({
      changes: z.array(
        z.object({
          op: z.enum(['add', 'set', 'use', 'remove']),
          name: z.string().optional(),
          itemId: z.string().optional(),
          quantity: z.union([z.string(), z.number()]).optional(),
          unit: z.string().optional(),
          location: z.string().nullable().optional(),
          expiresOn: S.date.nullable().optional(),
          ingredient: S.ingredientMeta.optional(),
        }),
      ),
    }),
    run: (c, i) => kitchen.applyPantryChanges(c.db, c.actor, i.changes),
  }),
  op({
    id: 'getKitchen',
    method: 'get',
    path: '/equipment',
    tag: 'Kitchen',
    scope: 'read',
    summary: 'Equipment with counts and designations',
    input: none,
    run: (c) => kitchen.getKitchen(c.db, c.actor),
  }),
  op({
    id: 'saveEquipment',
    method: 'post',
    path: '/equipment',
    tag: 'Kitchen',
    scope: 'write',
    status: 201,
    summary: 'Add equipment',
    input: z.object({
      item: z.string().min(1),
      count: z.number().int().min(0).optional(),
      designation: S.designation.nullable().optional(),
    }),
    run: (c, i) => kitchen.saveEquipment(c.db, c.actor, i),
  }),
  op({
    id: 'updateEquipment',
    method: 'patch',
    path: '/equipment/:id',
    tag: 'Kitchen',
    scope: 'write',
    summary: 'Change equipment',
    input: idParam.extend({
      item: z.string().optional(),
      count: z.number().int().min(0).optional(),
      designation: S.designation.nullable().optional(),
    }),
    run: (c, i) => kitchen.saveEquipment(c.db, c.actor, i),
  }),
  op({
    id: 'deleteEquipment',
    method: 'delete',
    path: '/equipment/:id',
    tag: 'Kitchen',
    scope: 'write',
    summary: 'Remove equipment',
    input: idParam,
    run: (c, i) => kitchen.saveEquipment(c.db, c.actor, { id: i.id, remove: true }),
  }),

  // ---- Sharing ----
  op({
    id: 'createShare',
    method: 'post',
    path: '/shares',
    tag: 'Sharing',
    scope: 'write',
    status: 201,
    summary:
      'Create a share link (the same link if one exists): a live link to a version or a dish (recipe with all versions), or a snapshot of a profile',
    input: z.object({ kind: z.enum(['version', 'dish', 'profile']), targetId: S.id }),
    run: (c, i) => sharing.createShare(c.db, c.actor, c.publicUrl, i),
  }),
  op({
    id: 'listShares',
    method: 'get',
    path: '/shares',
    tag: 'Sharing',
    scope: 'read',
    summary: 'Your active share links',
    input: none,
    run: (c) => sharing.listShares(c.db, c.actor, c.publicUrl),
  }),
  op({
    id: 'revokeShare',
    method: 'delete',
    path: '/shares/:id',
    tag: 'Sharing',
    scope: 'write',
    summary: 'Turn a share link off',
    input: idParam,
    run: (c, i) => sharing.revokeShare(c.db, c.actor, i.id),
  }),
  op({
    id: 'getShared',
    method: 'get',
    path: '/shared/:token',
    tag: 'Sharing',
    scope: 'read',
    public: true,
    summary: 'Read a shared recipe as it is now, or a shared profile (no sign-in needed)',
    input: z.object({ token: z.string() }),
    run: (c, i) => sharing.getShared(c.db, i.token),
  }),
  op({
    id: 'saveShared',
    method: 'post',
    path: '/shared/:token/save',
    tag: 'Sharing',
    scope: 'write',
    status: 201,
    summary:
      'Save a shared recipe to your household as an independent copy of how it is now (keeps its lineage; later edits by the author do not reach the copy)',
    input: z.object({ token: z.string() }),
    run: (c, i) => sharing.saveShared(c.db, c.actor, i.token),
  }),

  // ---- Public recipes ----
  op({
    id: 'publishRecipe',
    method: 'put',
    path: '/recipes/:id/public',
    tag: 'Public recipes',
    scope: 'write',
    summary:
      'Make your recipe public (or change how it is shown). Nothing is copied: the public recipe is your recipe as it is now, so edits reach it automatically. Anyone can find, rate and save it. Your profile name is shown as the author; set anonymous to hide it.',
    input: z.object({ id: S.id, anonymous: z.boolean().optional() }),
    run: (c, i) =>
      publicRecipes.publishRecipe(c.db, c.actor, { recipeId: i.id, anonymous: i.anonymous }),
  }),
  op({
    id: 'unpublishRecipe',
    method: 'delete',
    path: '/recipes/:id/public',
    tag: 'Public recipes',
    scope: 'write',
    summary: 'Take your recipe off the public list. Copies other people saved stay with them.',
    input: idParam,
    run: (c, i) => publicRecipes.unpublishRecipe(c.db, c.actor, i.id),
  }),
  op({
    id: 'listMyPublicRecipes',
    method: 'get',
    path: '/public-recipes/mine',
    tag: 'Public recipes',
    scope: 'read',
    summary: 'Your recipes that are public, with their ratings and saves',
    input: none,
    run: (c) => publicRecipes.listMyPublic(c.db, c.actor),
  }),
  op({
    id: 'searchPublicRecipes',
    method: 'get',
    path: '/public-recipes',
    tag: 'Public recipes',
    scope: 'read',
    public: true,
    optionalAuth: true,
    summary:
      'Search public recipes (no sign-in needed; with a key or token, results also show your rating and saved copy). Text search works like your own; filters apply to the lead version; sort by popular, top_rated, newest, a_z or quickest',
    input: S.publicSearchInput,
    run: (c, i) => publicRecipes.searchPublic(c.db, i, c.actor),
  }),
  op({
    id: 'getPublicRecipe',
    method: 'get',
    path: '/public-recipes/:id',
    tag: 'Public recipes',
    scope: 'read',
    public: true,
    optionalAuth: true,
    summary:
      'Read a public recipe with all its versions, its rating and its author (unless anonymous). No sign-in needed; with a key or token it also shows your rating, your saved copy and whether it is yours',
    input: idParam,
    run: (c, i) => publicRecipes.getPublicRecipe(c.db, i.id, c.actor),
  }),
  op({
    id: 'savePublicRecipe',
    method: 'post',
    path: '/public-recipes/:id/save',
    tag: 'Public recipes',
    scope: 'write',
    status: 201,
    summary:
      'Save a public recipe to your household as an independent copy that links back to the public original. Saving it again returns the copy you have.',
    input: idParam,
    run: (c, i) => publicRecipes.savePublicRecipe(c.db, c.actor, i.id),
  }),
  op({
    id: 'ratePublicRecipe',
    method: 'put',
    path: '/public-recipes/:id/rating',
    tag: 'Public recipes',
    scope: 'write',
    summary:
      'Rate a public recipe 1-5 stars (replaces your rating; null removes it). Not your own recipe.',
    input: z.object({ id: S.id, stars: z.number().int().min(1).max(5).nullable() }),
    run: (c, i) => publicRecipes.ratePublicRecipe(c.db, c.actor, i.id, i.stars),
  }),

  op({
    id: 'listMyPublicRatings',
    method: 'get',
    path: '/public-recipes/ratings/mine',
    tag: 'Public recipes',
    scope: 'read',
    summary:
      'The public recipes you have rated, with your stars (recipes that are not public right now are left out)',
    input: none,
    run: (c) => publicRecipes.listMyRatings(c.db, c.actor),
  }),

  // ---- Timers (kept in Sync Timers) ----
  op({
    id: 'getTimers',
    method: 'get',
    path: '/timers',
    tag: 'Timers',
    scope: 'read',
    summary: 'Your cooking timers in Sync Timers',
    description:
      'Timers made in Tavshil that are running, paused or ringing. `linked` is false when you don’t have Sync Timers on a phone.',
    input: none,
    run: (c) => timers.getTimers(c.timers, c.actor),
  }),
  op({
    id: 'startTimer',
    method: 'post',
    path: '/timers',
    tag: 'Timers',
    scope: 'write',
    summary: 'Start a timer that rings on your phones',
    description:
      'Returns your timers. Send your own `id` (a UUID) to make a retry safe. If `linked` is false, nothing was started.',
    input: S.timerStart,
    run: (c, i) => timers.startTimer(c.timers, c.actor, i),
  }),
  op({
    id: 'changeTimer',
    method: 'patch',
    path: '/timers/:id',
    tag: 'Timers',
    scope: 'write',
    summary: 'Pause, resume, rename, add time to, or stop the ring of a timer',
    description:
      'Returns your timers; one that has already ended is simply not among them. Changes apply to everyone the timer rings for, except `dismiss`, which stops it only for you.',
    input: S.timerChange,
    run: (c, { id, ...change }) => timers.changeTimer(c.timers, c.actor, id, change),
  }),
  op({
    id: 'cancelTimer',
    method: 'delete',
    path: '/timers/:id',
    tag: 'Timers',
    scope: 'write',
    summary: 'Cancel a timer for everyone it rings for',
    input: z.object({ id: S.timerId }),
    run: (c, i) => timers.cancelTimer(c.timers, c.actor, i.id),
  }),

  // ---- API keys (session only) ----
  op({
    id: 'listApiKeys',
    method: 'get',
    path: '/keys',
    tag: 'Account',
    scope: 'read',
    webOnly: true,
    summary: 'Your API keys (name, prefix, scope, last used)',
    input: none,
    run: (c) => sharing.listApiKeys(c.db, c.user.id),
  }),
  op({
    id: 'createApiKey',
    method: 'post',
    path: '/keys',
    tag: 'Account',
    scope: 'write',
    webOnly: true,
    status: 201,
    summary: 'Create an API key. The key is shown once.',
    input: z.object({ scope: z.enum(['read', 'write']), name: z.string().max(60).optional() }),
    run: (c, i) => sharing.createApiKey(c.db, c.user.id, i.scope, i.name),
  }),
  op({
    id: 'revokeApiKey',
    method: 'delete',
    path: '/keys/:id',
    tag: 'Account',
    scope: 'write',
    webOnly: true,
    summary: 'Revoke an API key',
    input: idParam,
    run: (c, i) => sharing.revokeApiKey(c.db, c.user.id, i.id),
  }),
]
