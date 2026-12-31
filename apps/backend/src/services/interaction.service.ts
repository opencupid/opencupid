import { mapProfileSummary } from '@/api/mappers/profile.mappers'
import { profileImageInclude } from '@/db/includes/profileIncludes'
import { blocklistWhereClause } from '@/db/includes/blocklistWhereClause'
import { notBlockedUserWhere } from '@/db/includes/notBlockedUserWhere'
import { prisma } from '@/lib/prisma'
import { closeEntry, lockMatchQueue, reopenAfterSmile } from './matchQueue.service'
import { MessageService } from './messaging.service'
import { ProfileMatchService, statusFlags } from './profileMatch.service'
import { pairEligibility, withVisibleImages } from './restrictedPhotoGrant'

import { Prisma } from '@prisma/client'
import {
  InteractionEdgePair,
  type InboxItem,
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

/** Smiles on the recipient's received list: not hidden, and not returned (a match). */
export const receivedLikesWhere = (profileId: string) =>
  ({
    toId: profileId,
    hiddenByRecipientAt: null,
    from: { likesReceived: { none: { fromId: profileId } } },
  }) satisfies Prisma.LikedProfileWhereInput

/** Returned smiles after which nobody has written yet, also when hidden before. */
const listedMatchesWhere = (profileId: string) =>
  ({
    isNew: true,
    from: { likesReceived: { some: { fromId: profileId } } },
  }) satisfies Prisma.LikedProfileWhereInput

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
  ): Promise<(InteractionEdgePair & { isNewLike: boolean }) | null> {
    if (fromId === toId) throw new Error('Cannot like yourself')

    const saved = await prisma.$transaction(async (tx) => {
      await lockMatchQueue(tx)
      if (!(await maySmileAt(tx, fromId, toId))) return null

      await tx.hiddenProfile.deleteMany({ where: { fromId, toId } }) // remove pass if exists

      const existing = await tx.likedProfile.findUnique({
        where: { fromId_toId: { fromId, toId } },
      })

      const returned = await tx.likedProfile.findUnique({
        where: { fromId_toId: { fromId: toId, toId: fromId } },
      })

      const like = await tx.likedProfile.upsert({
        where: { fromId_toId: { fromId, toId } },
        update: { isAnonymous },
        create: { fromId, toId, isAnonymous },
      })

      const isNewLike = !existing
      await closeEntry(tx, fromId, toId)
      if (isNewLike) await reopenAfterSmile(tx, fromId, toId)

      const isMatch = !!returned
      if (isNewLike && isMatch) {
        // The sender gets the match pop-up, so their own inbox has nothing new to show
        await tx.likedProfile.updateMany({
          where: { fromId: toId, toId: fromId, seenAt: null },
          data: { seenAt: new Date() },
        })
      }

      return { like, isNewLike, isMatch }
    })
    if (!saved) return null
    const { like, isNewLike, isMatch } = saved

    const { likedProfile, initiatorProfile } = await this.loadLikePair(fromId, toId)

    if (isMatch) {
      const conversation = await MessageService.getInstance().acceptConversationOnMatch(
        fromId,
        toId
      )
      // They already talk, so the inbox has no match to list
      if (conversation) await this.markMatchAsSeen(fromId, toId)
    }

    return {
      isMatch,
      to: toLikeEdge(likedProfile, like.createdAt, isMatch, like.isNew, like.isAnonymous),
      from: toLikeEdge(initiatorProfile, like.createdAt, isMatch, like.isNew, like.isAnonymous),
      isNewLike,
    }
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
   * What the profile's inbox lists: matches, then named smiles, then anonymous
   * ones, newest first within each. Every item is a smile the profile received.
   * An anonymous smile carries no profile until it is a match.
   */
  async getInbox(profileId: string, includeSmiles: boolean): Promise<InboxItem[]> {
    const smiles = await prisma.likedProfile.findMany({
      where: {
        toId: profileId,
        from: { ...statusFlags, ...blocklistWhereClause(profileId) },
        OR: [
          ...(includeSmiles ? [receivedLikesWhere(profileId)] : []),
          listedMatchesWhere(profileId),
        ],
      },
      include: {
        from: {
          include: {
            ...profileImageInclude({ includeRestricted: true }),
            likesReceived: { where: { fromId: profileId }, select: { id: true } },
          },
        },
      },
    })
    const isEligible = await pairEligibility(smiles.map((s) => [profileId, s.fromId] as const))

    return smiles
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((smile): InboxItem => {
        const isMatch = smile.from.likesReceived.length > 0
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
   * profile can only hide smiles it received. Idempotent, so a retried request
   * succeeds again. Returns false when the profile received no such smile.
   */
  async hideInboxItem(profileId: string, id: string): Promise<boolean> {
    const { count } = await prisma.likedProfile.updateMany({
      where: { id, toId: profileId },
      data: { hiddenByRecipientAt: new Date() },
    })
    return count > 0
  }

  /**
   * Records when the inbox first showed the recipient each of these items. One
   * that arrived too late for the shown list is not among them and stays unseen.
   * Scoped to toId so a profile can only mark smiles it received.
   */
  async markInboxSeen(profileId: string, ids: string[]): Promise<void> {
    await prisma.likedProfile.updateMany({
      where: { id: { in: ids }, toId: profileId, seenAt: null },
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
