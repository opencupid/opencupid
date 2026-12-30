import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

/** What a flag points at. Add `| { imageId: string }` when images become moderatable. */
export type ModerationTarget = { userContentId: string }

export type FlagResult = 'flagged' | 'already_flagged'
export type ClearResult = 'cleared' | 'not_flagged'

/**
 * Only writer of ModerationFlag and of the target's `isModerated` column, which
 * mirrors "has an active flag" so public reads don't need the flag table.
 * Both are written in one transaction, the flag first: its row (or unique
 * index entry) makes concurrent calls for the same target wait for each other.
 */
export class ModerationService {
  private static instance: ModerationService

  private constructor() {}

  static getInstance(): ModerationService {
    if (!ModerationService.instance) {
      ModerationService.instance = new ModerationService()
    }
    return ModerationService.instance
  }

  /** Blocks the target. An active flag is kept as is, with its original reason. */
  async flag(target: ModerationTarget, reason: string, flaggedBy: string): Promise<FlagResult> {
    try {
      await prisma.$transaction(async (tx) => {
        await tx.moderationFlag.create({ data: { ...target, reason, flaggedBy } })
        await this.setModerated(tx, target, true)
      })
      return 'flagged'
    } catch (err) {
      // The partial unique index allows one active flag per target.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return 'already_flagged'
      }
      throw err
    }
  }

  /** Lifts the target's active block; the cleared flag stays as history. */
  async clear(target: ModerationTarget, clearedBy: string): Promise<ClearResult> {
    return prisma.$transaction(async (tx) => {
      const { count } = await tx.moderationFlag.updateMany({
        where: { ...target, clearedAt: null },
        data: { clearedAt: new Date(), clearedBy },
      })
      if (count === 0) return 'not_flagged'
      await this.setModerated(tx, target, false)
      return 'cleared'
    })
  }

  private async setModerated(
    tx: Prisma.TransactionClient,
    target: ModerationTarget,
    isModerated: boolean
  ): Promise<void> {
    await tx.userContent.update({ where: { id: target.userContentId }, data: { isModerated } })
  }
}
