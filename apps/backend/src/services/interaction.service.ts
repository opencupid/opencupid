import { mapProfileSummary } from '@/api/mappers/profile.mappers'
import { profileImageInclude } from '@/db/includes/profileIncludes'
import { blocklistWhereClause } from '@/db/includes/blocklistWhereClause'
import { notBlockedUserWhere } from '@/db/includes/notBlockedUserWhere'
import { prisma } from '@/lib/prisma'
import { closeEntry, lockMatchQueue, reopenAfterSmile } from './matchQueue.service'
import { MessageService } from './messaging.service'
import { ProfileMatchService, statusFlags } from './profileMatch.service'
import { setReaction } from './reaction.service'
import { pairEligibility, withVisibleImages } from './restrictedPhotoGrant'

import { Prisma } from '@prisma/client'
import type { InboxItem, LikeResult } from '@zod/interaction/interaction.dto'

/**
 * Whether a smile may be sent. The rule under which the interaction context
 * offers one (a `stage`: both dating, mutually compatible, not blocked by the
 * target), plus no block by the sender or an admin. Reads through the
 * transaction, so it sees a block saved before the lock was taken.
 */
async function maySmileAt(
  tx: Prisma.TransactionClient,
  fromId: string,
  toId: string
): Promise<boolean> {
  const target = await tx.profile.findFirst({
    where: { id: toId, ...notBlockedUserWhere, ...blocklistWhereClause(fromId) },
    select: { id: true },
  })
  if (!target) return false
  return ProfileMatchService.getInstance().areProfilesMutuallyCompatible(fromId, toId, tx)
}

/** A smile still open for its recipient: neither returned nor dismissed. */
export const openSmileWhere = {
  kind: 'SMILE',
  matchedAt: null,
  closedAt: null,
} satisfies Prisma.ReactionWhereInput

/**
 * What the inbox lists: matches, and open smiles while the recipient's dating is
 * on. Dating is read from the database: the session keeps the old value when it is
 * switched on another device. An anonymous smile stays when either of the two
 * blocks the other: if it vanished, the block would tell who had sent it.
 */
const inboxWhere = (profileId: string) => {
  const notBlocked = { from: blocklistWhereClause(profileId) }
  return {
    toId: profileId,
    kind: 'SMILE',
    closedAt: null,
    from: statusFlags,
    OR: [
      { matchedAt: { not: null }, ...notBlocked },
      {
        matchedAt: null,
        to: { isDatingActive: true },
        OR: [{ isAnonymous: true }, notBlocked],
      },
    ],
  } satisfies Prisma.ReactionWhereInput
}

const inboxRank = (item: InboxItem) => (item.kind === 'match' ? 0 : item.profile ? 1 : 2)

export class InteractionService {
  private static instance: InteractionService

  public static getInstance(): InteractionService {
    if (!InteractionService.instance) {
      InteractionService.instance = new InteractionService()
    }
    return InteractionService.instance
  }

  private constructor() {}

  /**
   * Saves a smile. A repeated one succeeds, with `isNewLike` false. Returns null,
   * having changed nothing, when the smile is refused; the reason must not reach
   * the sender, who could learn of a block from it.
   */
  async like(
    fromId: string,
    toId: string,
    isAnonymous = true
  ): Promise<(LikeResult & { isNewLike: boolean }) | null> {
    if (fromId === toId) throw new Error('Cannot like yourself')

    const saved = await prisma.$transaction(async (tx) => {
      await lockMatchQueue(tx)
      if (!(await maySmileAt(tx, fromId, toId))) return null

      const { previous, matchId } = await setReaction(tx, fromId, toId, {
        kind: 'SMILE',
        isAnonymous,
      })
      const isNewLike = previous !== 'SMILE'
      await closeEntry(tx, fromId, toId)
      if (isNewLike) await reopenAfterSmile(tx, fromId, toId)

      return { isNewLike, matchId }
    })
    if (!saved) return null
    const { isNewLike, matchId } = saved
    const isMatch = matchId !== null

    const { likedProfile, initiatorProfile } = await this.loadLikePair(fromId, toId)

    if (isMatch) {
      const conversation = await MessageService.getInstance().acceptConversationOnMatch(
        fromId,
        toId
      )
      // They already talk, so the inbox has no match to list
      if (conversation) await this.closeMatch(fromId, toId)
    }

    return {
      isMatch,
      matchId,
      from: mapProfileSummary(initiatorProfile),
      to: mapProfileSummary(likedProfile),
      isNewLike,
    }
  }

  async updateLike(fromId: string, toId: string, data: { isAnonymous: boolean }): Promise<void> {
    await prisma.reaction.update({
      where: { fromId_toId: { fromId, toId }, kind: 'SMILE' },
      data: { isAnonymous: data.isAnonymous },
    })
  }

  /**
   * Both ends of a like, for a payload that goes to both: the liker's response
   * and the target's WebSocket event. Galleries are filtered with the pair's
   * eligibility, so neither end gets more than the other may see.
   */
  private async loadLikePair(fromId: string, toId: string) {
    const [likedProfile, initiatorProfile, isEligible] = await Promise.all([
      prisma.profile.findUniqueOrThrow({
        where: { id: toId },
        include: profileImageInclude({ includeRestricted: true }),
      }),
      prisma.profile.findUniqueOrThrow({
        where: { id: fromId },
        include: profileImageInclude({ includeRestricted: true }),
      }),
      pairEligibility([[fromId, toId]]),
    ])
    const canSee = isEligible(fromId, toId)
    return {
      likedProfile: withVisibleImages(likedProfile, canSee),
      initiatorProfile: withVisibleImages(initiatorProfile, canSee),
    }
  }

  /**
   * What the profile's inbox lists: matches, then named smiles, then anonymous
   * ones, newest first within each. Every item is a smile the profile received.
   * An anonymous smile carries no profile until it is a match.
   */
  async getInbox(profileId: string): Promise<InboxItem[]> {
    const smiles = await prisma.reaction.findMany({
      where: inboxWhere(profileId),
      include: { from: { include: profileImageInclude({ includeRestricted: true }) } },
      orderBy: { reactedAt: 'desc' },
    })
    const isEligible = await pairEligibility(smiles.map((s) => [profileId, s.fromId] as const))

    return smiles
      .map((smile): InboxItem => {
        const isMatch = smile.matchedAt !== null
        return {
          id: smile.id,
          kind: isMatch ? 'match' : 'smile',
          profile:
            smile.isAnonymous && !isMatch
              ? null
              : mapProfileSummary(
                  withVisibleImages(smile.from, isEligible(profileId, smile.fromId))
                ),
          isSeen: smile.seenAt !== null,
        }
      })
      .sort((a, b) => inboxRank(a) - inboxRank(b))
  }

  /**
   * Hides a received smile from the recipient's inbox. Scoped to toId so a
   * profile can only hide smiles it received. Does nothing when the smile is gone
   * or has become a match, which the recipient's list may not show yet.
   */
  async hideInboxItem(profileId: string, id: string): Promise<void> {
    await prisma.reaction.updateMany({
      where: { id, toId: profileId, kind: 'SMILE', matchedAt: null },
      data: { closedAt: new Date() },
    })
  }

  /**
   * Records when the inbox first showed the recipient each of these items. One
   * that arrived too late for the shown list is not among them and stays unseen.
   * Scoped to toId so a profile can only mark smiles it received.
   */
  async markInboxSeen(profileId: string, ids: string[]): Promise<void> {
    await prisma.reaction.updateMany({
      where: { id: { in: ids }, toId: profileId, seenAt: null },
      data: { seenAt: new Date() },
    })
  }

  /**
   * Takes a match off both inbox lists, once the two talk. Does nothing without one.
   * Two statements, outside a transaction: holding one row while waiting for the
   * other could deadlock with `setReaction`.
   */
  async closeMatch(profileAId: string, profileBId: string): Promise<void> {
    for (const pair of [
      { fromId: profileAId, toId: profileBId },
      { fromId: profileBId, toId: profileAId },
    ]) {
      await prisma.reaction.updateMany({
        where: { ...pair, matchedAt: { not: null }, closedAt: null },
        data: { closedAt: new Date() },
      })
    }
  }

  /**
   * Records a pass and takes back the passer's own like, if any. A like received
   * from the other person stays: removing it would show in the passer's received
   * count and reveal who sent an anonymous one. Returns null when the person no
   * longer exists.
   */
  async pass(fromId: string, toId: string): Promise<{ ownLikeRemoved: boolean } | null> {
    if (fromId === toId) throw new Error('Cannot pass yourself')

    return prisma.$transaction(async (tx) => {
      await lockMatchQueue(tx)
      const target = await tx.profile.findUnique({ where: { id: toId }, select: { id: true } })
      if (!target) return null

      const { previous } = await setReaction(tx, fromId, toId, { kind: 'PASS' })
      await closeEntry(tx, fromId, toId)
      return { ownLikeRemoved: previous === 'SMILE' }
    })
  }
}
