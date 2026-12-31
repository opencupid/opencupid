import cuid from 'cuid'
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
 * @returns the previous kind, and the id of the other person's smile if the two
 * match now: the match as `fromId`'s inbox lists it
 */
export async function setReaction(
  tx: Prisma.TransactionClient,
  fromId: string,
  toId: string,
  decision: Decision
): Promise<{ previous: ReactionKind; matchId: string | null }> {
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
  const matchId = decision.kind === 'SMILE' && theirs?.kind === 'SMILE' ? theirs.id : null

  if (previous === decision.kind) {
    if (mine && decision.kind === 'SMILE') {
      await tx.reaction.update({
        where: { id: mine.id },
        data: { isAnonymous: decision.isAnonymous },
      })
    }
    return { previous, matchId }
  }

  const now = new Date()
  const data = {
    ...decision,
    reactedAt: now,
    matchedAt: matchId ? now : null,
    // A smile is new to the recipient, but `emailedAt` and `notifiedAt` stay. It gets
    // a new id, or the recipient could tell from an earlier named one who sent it.
    ...(decision.kind === 'SMILE' ? { id: cuid(), seenAt: null, closedAt: null } : {}),
  }
  await tx.reaction.upsert({
    where: { fromId_toId: { fromId, toId } },
    update: data,
    create: { fromId, toId, ...data },
  })

  if (matchId) {
    await tx.reaction.update({
      where: { id: matchId },
      data: { matchedAt: now, closedAt: null },
    })
  } else if (theirs?.matchedAt) {
    await tx.reaction.update({
      where: { id: theirs.id },
      data: { matchedAt: null, closedAt: now },
    })
  }
  return { previous, matchId }
}
