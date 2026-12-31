import { todayIn } from '@beitecha/engine'
import { ageOn, type HouseholdLocation as CoreLocation } from '@tavshil/core'
import { and, eq, inArray, isNull } from 'drizzle-orm'

import * as s from '../db/schema'
import {
  forbidden,
  invalid,
  notFound,
  randomToken,
  conflict,
  ulid,
  type Actor,
  type Db,
  type Via,
} from './ctx'
import { mergePersonStatements } from './personRows'

/** Where a household is until it says otherwise. Reported as `locationSet: false`. */
export const DEFAULT_LOCATION: CoreLocation = {
  lat: 40.7128,
  lng: -74.006,
  timeZone: 'America/New_York',
  israel: false,
}

export interface UserIdentity {
  id: string
  name?: string | null
}

/**
 * The household a user acts in. The first request for a user with no household creates a household of one with
 * their own Person (BRIEF §3).
 */
export async function ensureActor(db: Db, user: UserIdentity, via: Via): Promise<Actor> {
  const found = await currentHouseholdId(db, user.id)
  if (found) return { userId: user.id, householdId: found, via }
  try {
    return { userId: user.id, householdId: await createHouseholdOfOne(db, user), via }
  } catch (e) {
    // A first visit sends several requests at once: the one that lost the race uses the winner's household.
    const winner = await currentHouseholdId(db, user.id)
    if (winner) return { userId: user.id, householdId: winner, via }
    throw e
  }
}

async function currentHouseholdId(db: Db, userId: string): Promise<string | undefined> {
  const rows = await db
    .select({ householdId: s.householdMembers.householdId })
    .from(s.householdMembers)
    .innerJoin(s.households, eq(s.households.id, s.householdMembers.householdId))
    .where(
      and(
        eq(s.householdMembers.userId, userId),
        isNull(s.householdMembers.deletedAt),
        isNull(s.households.deletedAt),
        eq(s.households.isGhost, false),
      ),
    )
    .orderBy(s.householdMembers.createdAt)
    .limit(1)
  return rows[0]?.householdId
}

async function createHouseholdOfOne(db: Db, user: UserIdentity): Promise<string> {
  const name = user.name?.trim() || 'Me'
  const id = ulid()
  await db.batch([
    ...newHousehold(db, user, id, name),
    db.insert(s.persons).values({ householdId: id, userId: user.id, name }),
  ])
  return id
}

/** The household and its owner's membership, to run in one batch. */
function newHousehold(db: Db, user: UserIdentity, id: string, name: string) {
  return [
    db.insert(s.households).values({ id, ownerUserId: user.id, name: `${name}'s household` }),
    db.insert(s.householdMembers).values({ householdId: id, userId: user.id, role: 'owner' }),
  ] as const
}

export async function loadHousehold(db: Db, householdId: string) {
  const [h] = await db
    .select()
    .from(s.households)
    .where(and(eq(s.households.id, householdId), isNull(s.households.deletedAt)))
  if (!h) throw notFound('Household')
  return h
}

export async function householdLocation(db: Db, householdId: string): Promise<CoreLocation> {
  const h = await loadHousehold(db, householdId)
  return (h.location as CoreLocation | null) ?? DEFAULT_LOCATION
}

/** Today's date in the household's time zone (never the viewer's clock). */
export async function householdToday(db: Db, householdId: string): Promise<string> {
  return todayIn((await householdLocation(db, householdId)).timeZone)
}

// ---------------------------------------------------------------------------------------------------------------

export async function getHousehold(db: Db, actor: Actor) {
  const h = await loadHousehold(db, actor.householdId)
  const members = await db
    .select()
    .from(s.householdMembers)
    .where(and(eq(s.householdMembers.householdId, h.id), isNull(s.householdMembers.deletedAt)))
  const people = await db
    .select()
    .from(s.persons)
    .where(and(eq(s.persons.householdId, h.id), isNull(s.persons.deletedAt)))
  const invites = await db
    .select()
    .from(s.householdInvites)
    .where(
      and(
        eq(s.householdInvites.householdId, h.id),
        isNull(s.householdInvites.revokedAt),
        isNull(s.householdInvites.acceptedAt),
        isNull(s.householdInvites.deletedAt),
      ),
    )
  const loc = (h.location as CoreLocation | null) ?? null
  return {
    id: h.id,
    name: h.name,
    ownerUserId: h.ownerUserId,
    isOwner: h.ownerUserId === actor.userId,
    location: loc ?? DEFAULT_LOCATION,
    locationSet: !!loc,
    today: todayIn((loc ?? DEFAULT_LOCATION).timeZone),
    members: members.map((m) => ({
      userId: m.userId,
      role: m.role,
      personId: people.find((p) => p.userId === m.userId)?.id ?? null,
      isYou: m.userId === actor.userId,
    })),
    persons: people.map((p) => ({
      id: p.id,
      name: p.name,
      isChild: p.isChild,
      birthDate: p.birthDate,
      spicy: p.spicy,
      age: p.birthDate ? ageOn(p.birthDate, todayIn((loc ?? DEFAULT_LOCATION).timeZone)) : null,
      userId: p.userId,
    })),
    pendingInvites: invites.map((i) => ({
      id: i.id,
      expiresAt: i.expiresAt,
      createdAt: i.createdAt,
    })),
  }
}

export async function updateHousehold(
  db: Db,
  actor: Actor,
  input: { name?: string; location?: s.HouseholdLocation },
) {
  const patch: Partial<typeof s.households.$inferInsert> = {}
  if (input.name) patch.name = input.name
  if (input.location) {
    try {
      todayIn(input.location.timeZone)
    } catch {
      throw invalid(`Unknown time zone "${input.location.timeZone}"`)
    }
    patch.location = input.location
  }
  if (Object.keys(patch).length)
    await db.update(s.households).set(patch).where(eq(s.households.id, actor.householdId))
  return getHousehold(db, actor)
}

// ---------------------------------------------------------------------------------------------------------------
// Invites: a link anyone signed in can open to join (BRIEF §3).

const INVITE_DAYS = 14

export async function createInvite(db: Db, actor: Actor, publicUrl: string) {
  const token = randomToken(24)
  const expiresAt = Date.now() + INVITE_DAYS * 86_400_000
  const [row] = await db
    .insert(s.householdInvites)
    .values({ householdId: actor.householdId, token, createdBy: actor.userId, expiresAt })
    .returning()
  return {
    id: row.id,
    token,
    url: `${publicUrl.replace(/\/$/, '')}/join/${token}`,
    expiresAt,
  }
}

export async function revokeInvite(db: Db, actor: Actor, inviteId: string) {
  const res = await db
    .update(s.householdInvites)
    .set({ revokedAt: Date.now() })
    .where(
      and(
        eq(s.householdInvites.id, inviteId),
        eq(s.householdInvites.householdId, actor.householdId),
      ),
    )
    .returning({ id: s.householdInvites.id })
  if (!res.length) throw notFound('Invite')
  return { revoked: true }
}

async function openInvite(db: Db, token: string) {
  const [inv] = await db
    .select()
    .from(s.householdInvites)
    .where(eq(s.householdInvites.token, token))
  if (!inv || inv.revokedAt || inv.acceptedAt || inv.expiresAt < Date.now())
    throw notFound('Invite')
  return inv
}

/** Adults the household added by name who have no account: any of them may be the person now joining. */
const unclaimedAdults = (db: Db, householdId: string) =>
  db
    .select()
    .from(s.persons)
    .where(
      and(
        eq(s.persons.householdId, householdId),
        isNull(s.persons.userId),
        isNull(s.persons.deletedAt),
        eq(s.persons.isChild, false),
      ),
    )
    .orderBy(s.persons.createdAt)

/** The one person whose full name, or else first name, matches. Null when nobody or more than one does. */
export function matchByName<T extends { name: string }>(
  people: T[],
  name?: string | null,
): T | null {
  const norm = (n: string) => n.trim().toLowerCase().replace(/\s+/g, ' ')
  const wanted = norm(name ?? '')
  if (!wanted) return null
  const full = people.filter((p) => norm(p.name) === wanted)
  if (full.length) return full.length === 1 ? full[0] : null
  const first = people.filter((p) => norm(p.name).split(' ')[0] === wanted.split(' ')[0])
  return first.length === 1 ? first[0] : null
}

/**
 * What an invite link opens: the household's name, and who in it the joiner may already be (with a guess by name),
 * so joining does not add them a second time.
 */
export async function previewInvite(db: Db, user: UserIdentity, token: string) {
  const inv = await openInvite(db, token)
  const h = await loadHousehold(db, inv.householdId)
  const people = await unclaimedAdults(db, h.id)
  return {
    householdName: h.name,
    expiresAt: inv.expiresAt,
    people: people.map((p) => ({ id: p.id, name: p.name })),
    suggestedPersonId: matchByName(people, user.name)?.id ?? null,
  }
}

/**
 * Joins the invite's household. The joiner's household of one is retired: their person, recipes and contacts move
 * with them (pantry, equipment and meals stay behind in the retired household). `personId` says which person already
 * in the household they are: the two are merged, so nobody is listed twice.
 */
export async function acceptInvite(
  db: Db,
  user: UserIdentity,
  token: string,
  personId?: string | null,
) {
  const inv = await openInvite(db, token)
  const actor = await ensureActor(db, user, 'web')
  if (actor.householdId === inv.householdId) return { householdId: inv.householdId, joined: false }
  const current = await db
    .select()
    .from(s.householdMembers)
    .where(
      and(
        eq(s.householdMembers.householdId, actor.householdId),
        isNull(s.householdMembers.deletedAt),
      ),
    )
  if (current.length > 1) throw conflict('Leave your current household before joining another one.')

  const target = inv.householdId
  const old = actor.householdId
  const claimed = personId
    ? (await unclaimedAdults(db, target)).find((p) => p.id === personId)
    : undefined
  if (personId && !claimed) throw notFound('Person')
  const [self] = await db
    .select()
    .from(s.persons)
    .where(
      and(
        eq(s.persons.householdId, old),
        eq(s.persons.userId, user.id),
        isNull(s.persons.deletedAt),
      ),
    )
  const claim = !claimed
    ? []
    : self
      ? mergePersonStatements(db, claimed, self)
      : [db.update(s.persons).set({ userId: user.id }).where(eq(s.persons.id, claimed.id))]
  await db.batch([
    db
      .update(s.persons)
      .set({ householdId: target })
      .where(and(eq(s.persons.householdId, old), eq(s.persons.userId, user.id))),
    db
      .update(s.recipes)
      .set({ householdId: target })
      .where(and(eq(s.recipes.householdId, old), eq(s.recipes.ownerUserId, user.id))),
    db
      .update(s.households)
      .set({ ghostOfHouseholdId: target })
      .where(eq(s.households.ghostOfHouseholdId, old)),
    db
      .update(s.householdMembers)
      .set({ deletedAt: Date.now() })
      .where(and(eq(s.householdMembers.householdId, old), eq(s.householdMembers.userId, user.id))),
    db
      .insert(s.householdMembers)
      .values({ householdId: target, userId: user.id, role: 'member' })
      // Someone who left and is joining again already has a (retired) row here.
      .onConflictDoUpdate({
        target: [s.householdMembers.householdId, s.householdMembers.userId],
        set: { role: 'member', deletedAt: null, createdAt: Date.now(), updatedAt: Date.now() },
      }),
    db.update(s.households).set({ deletedAt: Date.now() }).where(eq(s.households.id, old)),
    db
      .update(s.householdInvites)
      .set({ acceptedBy: user.id, acceptedAt: Date.now() })
      .where(eq(s.householdInvites.id, inv.id)),
    ...(claim as []),
  ])
  return { householdId: target, joined: true }
}

/** Leaving: a new household of one, taking the leaver's own recipes and person. Owners must hand over first. */
export async function leaveHousehold(db: Db, user: UserIdentity, actor: Actor) {
  const h = await loadHousehold(db, actor.householdId)
  const members = await db
    .select()
    .from(s.householdMembers)
    .where(and(eq(s.householdMembers.householdId, h.id), isNull(s.householdMembers.deletedAt)))
  if (members.length <= 1) throw conflict('You are the only member of this household.')
  if (h.ownerUserId === actor.userId)
    throw forbidden('Transfer ownership to another member before leaving.')
  return { householdId: await moveOut(db, h.id, user) }
}

/**
 * The owner removes a member who has an account. The same as that member leaving: they get a household of their own
 * with their own person and recipes, and lose access to this one.
 */
export async function removeMember(db: Db, actor: Actor, userId: string) {
  const h = await loadHousehold(db, actor.householdId)
  if (h.ownerUserId !== actor.userId) throw forbidden('Only the household owner can do this.')
  if (userId === actor.userId) throw invalid('You cannot remove yourself from your own household.')
  const [m] = await db
    .select()
    .from(s.householdMembers)
    .where(
      and(
        eq(s.householdMembers.householdId, h.id),
        eq(s.householdMembers.userId, userId),
        isNull(s.householdMembers.deletedAt),
      ),
    )
  if (!m) throw notFound('Member')
  const [p] = await db
    .select({ name: s.persons.name })
    .from(s.persons)
    .where(
      and(
        eq(s.persons.householdId, h.id),
        eq(s.persons.userId, userId),
        isNull(s.persons.deletedAt),
      ),
    )
  await moveOut(db, h.id, { id: userId, name: p?.name })
  return getHousehold(db, actor)
}

/** Moves a member, with their person and recipes, into a new household of one. Returns its id. */
async function moveOut(db: Db, householdId: string, user: UserIdentity): Promise<string> {
  const h = { id: householdId }
  const newId = ulid()
  await db.batch([
    // They no longer count at meals here that are still to come; what was already served stays history.
    db
      .update(s.mealAttendees)
      .set({ deletedAt: Date.now() })
      .where(
        and(
          isNull(s.mealAttendees.deletedAt),
          inArray(
            s.mealAttendees.mealId,
            db
              .select({ id: s.meals.id })
              .from(s.meals)
              .where(and(eq(s.meals.householdId, h.id), isNull(s.meals.settledAt))),
          ),
          inArray(
            s.mealAttendees.personId,
            db
              .select({ id: s.persons.id })
              .from(s.persons)
              .where(and(eq(s.persons.householdId, h.id), eq(s.persons.userId, user.id))),
          ),
        ),
      ),
    // An invite they made would let them (or whoever they sent it to) back in.
    db
      .update(s.householdInvites)
      .set({ revokedAt: Date.now() })
      .where(
        and(
          eq(s.householdInvites.householdId, h.id),
          eq(s.householdInvites.createdBy, user.id),
          isNull(s.householdInvites.acceptedAt),
          isNull(s.householdInvites.revokedAt),
        ),
      ),
    db
      .update(s.householdMembers)
      .set({ deletedAt: Date.now() })
      .where(and(eq(s.householdMembers.householdId, h.id), eq(s.householdMembers.userId, user.id))),
    ...newHousehold(db, user, newId, user.name?.trim() || 'Me'),
    db
      .update(s.persons)
      .set({ householdId: newId })
      .where(and(eq(s.persons.householdId, h.id), eq(s.persons.userId, user.id))),
    db
      .update(s.recipes)
      .set({ householdId: newId })
      .where(and(eq(s.recipes.householdId, h.id), eq(s.recipes.ownerUserId, user.id))),
  ])
  return newId
}

export async function transferOwnership(db: Db, actor: Actor, toUserId: string) {
  const h = await loadHousehold(db, actor.householdId)
  if (h.ownerUserId !== actor.userId) throw forbidden('Only the household owner can do this.')
  const [m] = await db
    .select()
    .from(s.householdMembers)
    .where(
      and(
        eq(s.householdMembers.householdId, h.id),
        eq(s.householdMembers.userId, toUserId),
        isNull(s.householdMembers.deletedAt),
      ),
    )
  if (!m) throw notFound('Member')
  await db.batch([
    db.update(s.households).set({ ownerUserId: toUserId }).where(eq(s.households.id, h.id)),
    db
      .update(s.householdMembers)
      .set({ role: 'member' })
      .where(
        and(eq(s.householdMembers.householdId, h.id), eq(s.householdMembers.userId, actor.userId)),
      ),
    db
      .update(s.householdMembers)
      .set({ role: 'owner' })
      .where(
        and(eq(s.householdMembers.householdId, h.id), eq(s.householdMembers.userId, toUserId)),
      ),
  ])
  return getHousehold(db, actor)
}
