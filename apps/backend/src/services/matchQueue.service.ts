import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { blocklistWhereClause } from '@/db/includes/blocklistWhereClause'
import { DatingEligibleProfileSchema } from '@zod/profile/profile.db'
import { areMutuallyCompatible, statusFlags } from './profileMatch.service'

type Tx = Prisma.TransactionClient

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
 * Serializes queue writes that depend on eligibility, until the transaction
 * ends. Call it before any read, so that everything read afterwards includes
 * what the previous holder committed. Relies on READ COMMITTED, the default
 * isolation level: a stricter one would keep the snapshot from before the wait.
 */
export async function lockMatchQueue(tx: Tx): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('match-queue'))`
}

/**
 * Brings every entry with this profile, as viewer or as candidate, in line with
 * who is eligible now and who has been acted on. Idempotent; writes only rows
 * that change, never deletes an entry and never clears `closedAt`.
 */
export async function syncProfile(profileId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockMatchQueue(tx)

    // Entries are read before smiles and passes: if a returning smile removes
    // the pass in between, its entry is seen as closed and stays untouched.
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
      data: Prisma.MatchQueueEntryUpdateManyMutationInput
    ) => {
      if (!changed.length) return
      const where = { OR: changed.map(({ viewerId, candidateId }) => ({ viewerId, candidateId })) }
      await tx.matchQueueEntry.updateMany({ where, data })
    }
    await updateEntries(
      entries.filter((e) => !e.isEligible && eligible.has(e)),
      { isEligible: true }
    )
    await updateEntries(
      entries.filter((e) => e.isEligible && !eligible.has(e)),
      { isEligible: false }
    )
    await updateEntries(
      entries.filter((e) => !e.closedAt && acted.has(e)),
      { closedAt: now }
    )
  })
}

/**
 * Syncs everyone with dating on, plus viewers who still have an eligible entry
 * (dating may have been switched off without a sync). Returns how many.
 */
export async function syncAllDatingProfiles(): Promise<number> {
  const profiles = await prisma.profile.findMany({
    where: { OR: [{ isDatingActive: true }, { matchQueue: { some: { isEligible: true } } }] },
    select: { id: true },
  })
  for (const { id } of profiles) await syncProfile(id)
  return profiles.length
}

type Pair = { viewerId: string; candidateId: string }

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
  const sentOrReceived = {
    where: { OR: [{ fromId: profileId }, { toId: profileId }] },
    select: { fromId: true, toId: true },
  }
  const likes = await tx.likedProfile.findMany(sentOrReceived)
  const passes = await tx.hiddenProfile.findMany(sentOrReceived)
  const conversations = await tx.conversation.findMany({
    where: { OR: [{ profileAId: profileId }, { profileBId: profileId }] },
    select: { profileAId: true, profileBId: true },
  })

  return new PairSet([
    ...[...likes, ...passes].map(({ fromId, toId }) => ({ viewerId: fromId, candidateId: toId })),
    // A side is null once that account has been deleted.
    ...conversations.flatMap(({ profileAId: a, profileBId: b }) =>
      a && b
        ? [
            { viewerId: a, candidateId: b },
            { viewerId: b, candidateId: a },
          ]
        : []
    ),
  ])
}
