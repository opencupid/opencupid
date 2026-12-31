import { mapProfileSummary } from '@/api/mappers/profile.mappers'
import { profileImageInclude } from '@/db/includes/profileIncludes'
import { blocklistWhereClause } from '@/db/includes/blocklistWhereClause'
import { notBlockedUserWhere } from '@/db/includes/notBlockedUserWhere'
import { prisma } from '@/lib/prisma'
import { closeEntry, lockMatchQueue, reopenAfterSmile } from './matchQueue.service'
import { MessageService } from './messaging.service'
import { ProfileMatchService } from './profileMatch.service'
import { pairEligibility, withVisibleImages } from './restrictedPhotoGrant'

import { Prisma } from '@prisma/client'
import {
  InteractionEdgePair,
  type InteractionEdge,
  type ReceivedLike,
} from '@zod/interaction/interaction.dto'

function toLikeEdge(
  profile: Prisma.ProfileGetPayload<{
    include: { profileImages: { include: { image: true } } }
  }>,
  createdAt: Date,
  isMatch: boolean,
  isNew = true,
  isAnonymous = true
): InteractionEdge {
  return {
    profile: mapProfileSummary(profile),
    isMatch,
    isNew,
    isAnonymous,
    createdAt: createdAt.toISOString(),
  }
}

/**
 * Whether a smile may be sent. The rule under which the interaction context
 * offers one (canLike: both dating, mutually compatible, not blocked by the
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

/** Smiles on the recipient's received list: not hidden, and not returned (a match). */
export const receivedLikesWhere = (profileId: string) =>
  ({
    toId: profileId,
    hiddenByRecipientAt: null,
    from: { likesReceived: { none: { fromId: profileId } } },
  }) satisfies Prisma.LikedProfileWhereInput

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
  ): Promise<(InteractionEdgePair & { isNewLike: boolean }) | null> {
    if (fromId === toId) throw new Error('Cannot like yourself')

    const saved = await prisma.$transaction(async (tx) => {
      await lockMatchQueue(tx)
      if (!(await maySmileAt(tx, fromId, toId))) return null

      await tx.hiddenProfile.deleteMany({ where: { fromId, toId } }) // remove pass if exists

      const existing = await tx.likedProfile.findUnique({
        where: { fromId_toId: { fromId, toId } },
      })

      const like = await tx.likedProfile.upsert({
        where: { fromId_toId: { fromId, toId } },
        update: { isAnonymous },
        create: { fromId, toId, isAnonymous },
      })

      const isNewLike = !existing
      await closeEntry(tx, fromId, toId)
      if (isNewLike) await reopenAfterSmile(tx, fromId, toId)

      return { like, isNewLike }
    })
    if (!saved) return null
    const { like, isNewLike } = saved

    const { likedProfile, initiatorProfile } = await this.loadLikePair(fromId, toId)

    const isMatch = await prisma.likedProfile.findUnique({
      where: { fromId_toId: { fromId: toId, toId: fromId } },
    })

    // If this is a match, update any existing conversation status to ACCEPTED
    if (isMatch) {
      const messageService = MessageService.getInstance()
      await messageService.acceptConversationOnMatch(fromId, toId)
    }

    const response: InteractionEdgePair & { isNewLike: boolean } = {
      isMatch: !!isMatch,
      to: toLikeEdge(likedProfile, like.createdAt, !!isMatch, like.isNew, like.isAnonymous),
      from: toLikeEdge(initiatorProfile, like.createdAt, !!isMatch, like.isNew, like.isAnonymous),
      isNewLike,
    }

    return response
  }

  async updateLike(
    fromId: string,
    toId: string,
    data: { isAnonymous: boolean }
  ): Promise<InteractionEdgePair> {
    const like = await prisma.likedProfile.update({
      where: { fromId_toId: { fromId, toId } },
      data: { isAnonymous: data.isAnonymous },
    })

    const { likedProfile, initiatorProfile } = await this.loadLikePair(fromId, toId)

    const isMatch = await prisma.likedProfile.findUnique({
      where: { fromId_toId: { fromId: toId, toId: fromId } },
    })

    return {
      isMatch: !!isMatch,
      to: toLikeEdge(likedProfile, like.createdAt, !!isMatch, like.isNew, like.isAnonymous),
      from: toLikeEdge(initiatorProfile, like.createdAt, !!isMatch, like.isNew, like.isAnonymous),
    }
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

  async unlike(fromId: string, toId: string): Promise<void> {
    await prisma.likedProfile.deleteMany({
      where: { fromId, toId },
    })
  }

  async getLikesReceivedCount(profileId: string): Promise<number> {
    return prisma.likedProfile.count({
      where: receivedLikesWhere(profileId),
    })
  }

  async getLikesReceived(profileId: string): Promise<ReceivedLike[]> {
    const likes = await prisma.likedProfile.findMany({
      where: receivedLikesWhere(profileId),
      orderBy: [{ isAnonymous: 'asc' }, { createdAt: 'desc' }],
      include: {
        from: {
          include: profileImageInclude({ includeRestricted: true }),
        },
      },
    })
    const isEligible = await pairEligibility(likes.map((l) => [profileId, l.fromId] as const))

    return likes.map((like) => ({
      id: like.id,
      profile: like.isAnonymous
        ? null
        : mapProfileSummary(withVisibleImages(like.from, isEligible(profileId, like.fromId))),
      isMatch: false,
      isNew: like.isNew,
      isSeen: like.seenAt !== null,
      isAnonymous: like.isAnonymous,
      createdAt: like.createdAt.toISOString(),
    }))
  }

  /**
   * Hides a received like from the recipient's list. Scoped to toId so a
   * profile can only hide likes it received. Idempotent, so a retried request
   * succeeds again. Returns false when the profile received no such like.
   */
  async hideReceivedLike(profileId: string, likeId: string): Promise<boolean> {
    const { count } = await prisma.likedProfile.updateMany({
      where: { id: likeId, toId: profileId },
      data: { hiddenByRecipientAt: new Date() },
    })
    return count > 0
  }

  /**
   * Records when the inbox first showed the recipient each of these likes. A like
   * that arrived too late for the shown list is not among them and stays unseen.
   * Scoped to toId so a profile can only mark likes it received.
   */
  async markReceivedLikesSeen(profileId: string, likeIds: string[]): Promise<void> {
    await prisma.likedProfile.updateMany({
      where: { id: { in: likeIds }, toId: profileId, seenAt: null },
      data: { seenAt: new Date() },
    })
  }

  async getLikesSent(profileId: string): Promise<InteractionEdge[]> {
    const likes = await prisma.likedProfile.findMany({
      where: { fromId: profileId },
      include: {
        to: {
          include: profileImageInclude({ includeRestricted: true }),
        },
      },
    })
    const isEligible = await pairEligibility(likes.map((l) => [profileId, l.toId] as const))

    return likes.map((like) =>
      toLikeEdge(
        withVisibleImages(like.to, isEligible(profileId, like.toId)),
        like.createdAt,
        false,
        like.isNew,
        like.isAnonymous
      )
    )
  }

  async getMatches(profileId: string): Promise<InteractionEdge[]> {
    const matches = await prisma.likedProfile.findMany({
      where: {
        fromId: profileId,
        isNew: true,
        to: {
          likesSent: {
            some: { toId: profileId },
          },
        },
      },
      include: {
        to: {
          include: profileImageInclude({ includeRestricted: true }),
        },
      },
    })
    const isEligible = await pairEligibility(matches.map((l) => [profileId, l.toId] as const))

    return matches.map((like) =>
      toLikeEdge(
        withVisibleImages(like.to, isEligible(profileId, like.toId)),
        like.createdAt,
        true,
        like.isNew,
        like.isAnonymous
      )
    )
  }

  /**
   * The listed matches (see getMatches) whose like the profile's inbox has not
   * shown yet, neither as a received smile nor as a match.
   */
  async getNewMatchesCount(profileId: string): Promise<number> {
    return await prisma.likedProfile.count({
      where: {
        fromId: profileId,
        to: {
          likesSent: {
            some: { toId: profileId, seenAt: null },
          },
        },
        isNew: true,
      },
    })
  }

  /**
   * Records when the inbox first showed the profile its matches with these
   * people, on the likes received from them. The matches stay listed until
   * someone writes, see markMatchAsSeen.
   */
  async markMatchesSeen(profileId: string, matchedProfileIds: string[]): Promise<void> {
    await prisma.likedProfile.updateMany({
      where: { fromId: { in: matchedProfileIds }, toId: profileId, seenAt: null },
      data: { seenAt: new Date() },
    })
  }

  /**
   * Marks any mutual likes between profileA and profileB as no longer "new",
   * which takes the match off the inbox list.
   */
  async markMatchAsSeen(profileAId: string, profileBId: string): Promise<void> {
    await prisma.likedProfile.updateMany({
      where: {
        OR: [
          { fromId: profileAId, toId: profileBId, isNew: true },
          { fromId: profileBId, toId: profileAId, isNew: true },
        ],
      },
      data: {
        isNew: false,
      },
    })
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

      const { count } = await tx.likedProfile.deleteMany({ where: { fromId, toId } })
      await tx.hiddenProfile.upsert({
        where: { fromId_toId: { fromId, toId } },
        update: {},
        create: { fromId, toId },
      })
      await closeEntry(tx, fromId, toId)
      return { ownLikeRemoved: count > 0 }
    })
  }

  async unpass(fromId: string, toId: string): Promise<void> {
    await prisma.hiddenProfile.deleteMany({ where: { fromId, toId } })
  }

  async getHiddenProfileIds(profileId: string): Promise<string[]> {
    const hidden = await prisma.hiddenProfile.findMany({
      where: { fromId: profileId },
      select: { toId: true },
    })
    return hidden.map((h) => h.toId)
  }
}
