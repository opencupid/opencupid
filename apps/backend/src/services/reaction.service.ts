import type { Prisma, ReactionKind } from '@prisma/client'

type Decision = { kind: 'SMILE'; isAnonymous: boolean } | { kind: 'PASS' | 'NONE' }

/**
 * Records what one profile decided about another. The only place that changes a
 * reaction's `kind` or `matchedAt`, so both rows of a pair always agree on whether
 * they match. Call it with the match queue lock held (`lockMatchQueue`).
 *
 * A match lists both smiles in the inbox again, also one that was dismissed. When
 * a match ends, the other person's smile is closed: whoever ended it knows about
 * the smile and has answered it.
 *
 * @returns the previous kind, and whether the two match now
 */
export async function setReaction(
  tx: Prisma.TransactionClient,
  fromId: string,
  toId: string,
  decision: Decision
): Promise<{ previous: ReactionKind; isMatch: boolean }> {
  const pair = await tx.reaction.findMany({
    where: {
      OR: [
        { fromId, toId },
        { fromId: toId, toId: fromId },
      ],
    },
    select: { id: true, fromId: true, kind: true, matchedAt: true },
  })
  const mine = pair.find((r) => r.fromId === fromId)
  const theirs = pair.find((r) => r.fromId === toId)
  const previous = mine?.kind ?? 'NONE'
  const isMatch = decision.kind === 'SMILE' && theirs?.kind === 'SMILE'

  if (previous === decision.kind) {
    if (mine && decision.kind === 'SMILE') {
      await tx.reaction.update({
        where: { id: mine.id },
        data: { isAnonymous: decision.isAnonymous },
      })
    }
    return { previous, isMatch }
  }

  const now = new Date()
  const data = {
    ...decision,
    reactedAt: now,
    matchedAt: isMatch ? now : null,
    // A smile is new to the recipient, but `emailedAt` and `notifiedAt` stay
    ...(decision.kind === 'SMILE' ? { seenAt: null, closedAt: null } : {}),
  }
  await tx.reaction.upsert({
    where: { fromId_toId: { fromId, toId } },
    update: data,
    create: { fromId, toId, ...data },
  })

  if (theirs && isMatch) {
    await tx.reaction.update({
      where: { id: theirs.id },
      data: { matchedAt: now, closedAt: null },
    })
  } else if (theirs?.matchedAt) {
    await tx.reaction.update({
      where: { id: theirs.id },
      data: { matchedAt: null, closedAt: now },
    })
  }
  return { previous, isMatch }
}
