import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { mapProfileToPublic } from '@/api/mappers/profile.mappers'
import { blocklistWhereClause } from '@/db/includes/blocklistWhereClause'
import { haversineKm } from '@shared/maps'
import { toGeoPoint } from '@zod/dto/location.dto'
import type { MatchQueueItem } from '@zod/matchQueue/matchQueue.dto'
import { DatingEligibleProfileSchema } from '@zod/profile/profile.db'
import { SEGMENT_WITHOUT_SUMMARY } from './browseRanking.service'
import { rankQueue } from './matchQueueRanking'
import { ProfileService } from './profile.service'
import { areMutuallyCompatible, statusFlags } from './profileMatch.service'
import { setReaction } from './reaction.service'
import { pairEligibility } from './restrictedPhotoGrant'

type Tx = Prisma.TransactionClient

/** Most candidates returned at once; the client asks again when it runs out. */
const QUEUE_LIMIT = 50

const eligibilitySelect = {
  id: true,
  isDatingActive: true,
  isHiddenFromResults: true,
  birthday: true,
  gender: true,
  hasKids: true,
  prefAgeMin: true,
  prefAgeMax: true,
  prefGender: true,
  prefKids: true,
} satisfies Prisma.ProfileSelect

/**
 * Serializes the sync with smiles, passes and blocks, until the transaction
 * ends. Everything read afterwards includes what the previous holder committed.
 * Relies on READ COMMITTED, the default isolation level: a stricter one would
 * keep the snapshot from before the wait. Call it before the transaction writes
 * anything, so that nobody waits here holding row locks.
 */
export async function lockMatchQueue(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('match-queue'))`
}

/** How many entries a sync wrote, by kind of change. */
export type SyncChanges = { added: number; enabled: number; disabled: number; closed: number }

/**
 * Brings every entry with this profile, as viewer or as candidate, in line with
 * who is eligible now and who has been acted on. Idempotent; writes only rows
 * that change, never deletes an entry and never clears `closedAt`.
 */
export async function syncProfile(profileId: string): Promise<SyncChanges> {
  return prisma.$transaction(async (tx) => {
    await lockMatchQueue(tx)

    const entries = await tx.matchQueueEntry.findMany({
      where: { OR: [{ viewerId: profileId }, { candidateId: profileId }] },
      select: { viewerId: true, candidateId: true, isEligible: true, closedAt: true },
    })
    const eligible = await findEligiblePairs(tx, profileId)
    const acted = await findActedPairs(tx, profileId)

    const now = new Date()
    const existing = new PairSet(entries)
    const missing = eligible.pairs.filter((pair) => !existing.has(pair))
    if (missing.length) {
      await tx.matchQueueEntry.createMany({
        data: missing.map((pair) => ({
          ...pair,
          isEligible: true,
          closedAt: acted.has(pair) ? now : null,
        })),
      })
    }

    const updateEntries = async (
      changed: Pair[],
      data: Prisma.MatchQueueEntryUpdateManyMutationInput,
      where: Prisma.MatchQueueEntryWhereInput = {}
    ) => {
      if (!changed.length) return
      const OR = changed.map(({ viewerId, candidateId }) => ({ viewerId, candidateId }))
      await tx.matchQueueEntry.updateMany({ where: { ...where, OR }, data })
    }
    const enabled = entries.filter((e) => !e.isEligible && eligible.has(e))
    const disabled = entries.filter((e) => e.isEligible && !eligible.has(e))
    const closed = entries.filter((e) => !e.closedAt && acted.has(e))
    await updateEntries(enabled, { isEligible: true })
    await updateEntries(disabled, { isEligible: false })
    await updateEntries(closed, { closedAt: now }, { closedAt: null })

    return {
      added: missing.length,
      enabled: enabled.length,
      disabled: disabled.length,
      closed: closed.length,
    }
  })
}

export interface SyncAllCallbacks {
  onSynced?: (profileId: string, changes: SyncChanges) => Promise<void> | void
  /** Called after each profile is synced. */
  onProgress?: (synced: number, total: number) => Promise<void> | void
}

/**
 * Syncs everyone with dating on, plus viewers who still have an eligible entry
 * (dating may have been switched off without a sync). Returns how many.
 */
export async function syncAllDatingProfiles({
  onSynced,
  onProgress,
}: SyncAllCallbacks = {}): Promise<number> {
  const profiles = await prisma.profile.findMany({
    where: { OR: [{ isDatingActive: true }, { matchQueue: { some: { isEligible: true } } }] },
    select: { id: true },
  })
  for (const [i, { id }] of profiles.entries()) {
    const changes = await syncProfile(id)
    await onSynced?.(id, changes)
    await onProgress?.(i + 1, profiles.length)
  }
  return profiles.length
}

/** Closes the viewer's entry after a smile or pass, if it is open. */
export async function closeEntry(tx: Tx, viewerId: string, candidateId: string): Promise<void> {
  await tx.matchQueueEntry.updateMany({
    where: { viewerId, candidateId, closedAt: null },
    data: { closedAt: new Date() },
  })
}

/** Closes the open entries in both directions, once the pair has a conversation. */
export async function closePair(tx: Tx, aId: string, bId: string): Promise<void> {
  await tx.matchQueueEntry.updateMany({
    where: { closedAt: null, OR: bothDirections(aId, bId) },
    data: { closedAt: new Date() },
  })
}

/** Makes the entries in both directions ineligible, after a block. */
export async function disablePair(tx: Tx, aId: string, bId: string): Promise<void> {
  await tx.matchQueueEntry.updateMany({
    where: { OR: bothDirections(aId, bId) },
    data: { isEligible: false },
  })
}

/**
 * After a new smile, brings the sender back to the queue of a recipient who had
 * passed on them, and undoes that pass. Happens once per entry, and not when
 * the two have a conversation in any status. The entry's eligibility isn't checked:
 * a smile sent while it is ineligible, e.g. because the sender is hidden from
 * results, uses up the single return, and the sender is back only once it is
 * eligible again. Returns whether it reopened.
 */
export async function reopenAfterSmile(tx: Tx, fromId: string, toId: string): Promise<boolean> {
  const pair = { viewerId: toId, candidateId: fromId }
  const entry = await tx.matchQueueEntry.findFirst({
    where: { ...pair, reopenedAt: null },
    select: { viewerId: true },
  })
  if (!entry) return false

  const conversation = await tx.conversation.findFirst({
    where: {
      OR: [
        { profileAId: fromId, profileBId: toId },
        { profileAId: toId, profileBId: fromId },
      ],
    },
    select: { id: true },
  })
  if (conversation) return false

  const pass = await tx.reaction.findFirst({
    where: { fromId: toId, toId: fromId, kind: 'PASS' },
    select: { id: true },
  })
  if (!pass) return false
  await setReaction(tx, toId, fromId, { kind: 'NONE' })

  await tx.matchQueueEntry.updateMany({
    where: pair,
    data: { reopenedAt: new Date(), closedAt: null, shownAt: null },
  })
  return true
}

/**
 * The entries whose candidate the viewer can smile at or pass on. The candidate's
 * status is checked again, because entries can lag behind it until the sync has run.
 */
const offeredTo = (viewerId: string) =>
  ({
    viewerId,
    isEligible: true,
    closedAt: null,
    candidate: { ...statusFlags, isHiddenFromResults: false },
  }) satisfies Prisma.MatchQueueEntryWhereInput

/**
 * The viewer's best candidates in order. Distance and activity only decide the
 * order, and an anonymous smile has no effect on the result. Dating and preferences
 * are checked again, for the same reason as the status in `offeredTo`.
 */
export async function getQueue(viewerId: string, locale: string): Promise<MatchQueueItem[]> {
  const [viewer, entries] = await Promise.all([
    prisma.profile.findUniqueOrThrow({
      where: { id: viewerId },
      select: { lat: true, lon: true },
    }),
    prisma.matchQueueEntry.findMany({
      where: offeredTo(viewerId),
      select: {
        candidateId: true,
        candidate: {
          select: { lat: true, lon: true, activitySummary: { select: { segment: true } } },
        },
      },
    }),
  ])

  const isEligible = await pairEligibility(entries.map((e) => [viewerId, e.candidateId] as const))
  const eligible = entries.filter((e) => isEligible(viewerId, e.candidateId))

  const home = toGeoPoint(viewer)
  const ids = rankQueue(
    eligible.map(({ candidateId, candidate }) => {
      const location = toGeoPoint(candidate)
      return {
        id: candidateId,
        distanceKm: home && location ? haversineKm(home, location) : null,
        segment: candidate.activitySummary?.segment ?? SEGMENT_WITHOUT_SUMMARY,
      }
    })
  ).slice(0, QUEUE_LIMIT)

  const [profiles, namedSmiles] = await Promise.all([
    ProfileService.getInstance().getProfilesPublicByIds(ids, viewerId, { includeRestricted: true }),
    prisma.reaction.findMany({
      where: { toId: viewerId, fromId: { in: ids }, kind: 'SMILE', isAnonymous: false },
      select: { fromId: true },
    }),
  ])
  const byId = new Map(profiles.map((p) => [p.id, p]))
  const smiledAtMe = new Set(namedSmiles.map((l) => l.fromId))

  return ids.flatMap((id) => {
    const raw = byId.get(id)
    if (!raw) return []
    // The pair is eligible, which grants the dating fields and restricted photos.
    return [
      { profile: mapProfileToPublic(raw, true, locale, true), smiledAtMe: smiledAtMe.has(id) },
    ]
  })
}

/** Whether anyone offered to the viewer has not been shown yet. */
export async function hasNew(viewerId: string): Promise<boolean> {
  const entry = await prisma.matchQueueEntry.findFirst({
    where: { ...offeredTo(viewerId), shownAt: null },
    select: { candidateId: true },
  })
  return entry !== null
}

/** Records when the candidate's card was first displayed to the viewer. */
export async function markShown(viewerId: string, candidateId: string): Promise<void> {
  await prisma.matchQueueEntry.updateMany({
    where: { viewerId, candidateId, shownAt: null },
    data: { shownAt: new Date() },
  })
}

/** Records that these candidates were counted in an email to the viewer. */
export async function markEmailed(
  viewerId: string,
  candidateIds: string[],
  at: Date
): Promise<void> {
  await prisma.matchQueueEntry.updateMany({
    where: { viewerId, candidateId: { in: candidateIds } },
    data: { emailedAt: at },
  })
}

type Pair = { viewerId: string; candidateId: string }

const bothDirections = (aId: string, bId: string): Pair[] => [
  { viewerId: aId, candidateId: bId },
  { viewerId: bId, candidateId: aId },
]

/** Viewer/candidate pairs, looked up by value. */
class PairSet {
  private readonly keys: Set<string>

  constructor(readonly pairs: Pair[]) {
    this.keys = new Set(pairs.map(PairSet.key))
  }

  has(pair: Pair): boolean {
    return this.keys.has(PairSet.key(pair))
  }

  private static key({ viewerId, candidateId }: Pair) {
    return `${viewerId}:${candidateId}`
  }
}

/**
 * The pairs with this profile in which the candidate may be offered to the
 * viewer. A profile hidden from results has a queue but is in nobody else's, so
 * the two directions can differ.
 */
async function findEligiblePairs(tx: Tx, profileId: string): Promise<PairSet> {
  const row = await tx.profile.findFirst({
    where: { id: profileId, ...statusFlags },
    select: eligibilitySelect,
  })
  const self = DatingEligibleProfileSchema.safeParse(row)
  if (!row || !self.success) return new PairSet([])

  const others = await tx.profile.findMany({
    where: {
      ...statusFlags,
      id: { not: profileId },
      isDatingActive: true,
      ...blocklistWhereClause(profileId),
    },
    select: eligibilitySelect,
  })
  const pairs = others.flatMap((other) => {
    const parsed = DatingEligibleProfileSchema.safeParse(other)
    if (!parsed.success || !areMutuallyCompatible(self.data, parsed.data)) return []
    return [
      ...(other.isHiddenFromResults ? [] : [{ viewerId: profileId, candidateId: other.id }]),
      ...(row.isHiddenFromResults ? [] : [{ viewerId: other.id, candidateId: profileId }]),
    ]
  })
  return new PairSet(pairs)
}

/**
 * The pairs with this profile in which the viewer has smiled at or passed on
 * the candidate, or the two have a conversation in any status.
 */
async function findActedPairs(tx: Tx, profileId: string): Promise<PairSet> {
  const reactions = await tx.reaction.findMany({
    where: { kind: { not: 'NONE' }, OR: [{ fromId: profileId }, { toId: profileId }] },
    select: { fromId: true, toId: true },
  })
  const conversations = await tx.conversation.findMany({
    where: { OR: [{ profileAId: profileId }, { profileBId: profileId }] },
    select: { profileAId: true, profileBId: true },
  })

  return new PairSet([
    ...reactions.map(({ fromId, toId }) => ({ viewerId: fromId, candidateId: toId })),
    // A side is null once that account has been deleted.
    ...conversations.flatMap(({ profileAId: a, profileBId: b }) =>
      a && b ? bothDirections(a, b) : []
    ),
  ])
}
