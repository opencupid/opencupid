import { prisma } from '@/lib/prisma'

const ONE_DAY_MS = 24 * 60 * 60 * 1000

/**
 * Claims the one live notification a sender's smiles may cause at a recipient in 24
 * hours, so that taking a smile back and sending it again can't flood them.
 * Returns false while an earlier claim lasts.
 */
export async function claimSmileNotification(fromId: string, toId: string): Promise<boolean> {
  const now = new Date()
  const { count } = await prisma.reaction.updateMany({
    where: {
      fromId,
      toId,
      OR: [{ notifiedAt: null }, { notifiedAt: { lt: new Date(now.getTime() - ONE_DAY_MS) } }],
    },
    data: { notifiedAt: now },
  })
  return count > 0
}
