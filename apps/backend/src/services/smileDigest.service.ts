import { blocklistWhereClause } from '@/db/includes/blocklistWhereClause'
import { logger } from '@/lib/logger'
import { prisma } from '@/lib/prisma'
import { emailPreferencesSelect } from './emailPreference.service'
import { receivedLikesWhere } from './interaction.service'
import { LOGIN_LINK_TTL_MS } from './nearbyDigest.service'
import { notifierService } from './notifier.service'
import { statusFlags } from './profileMatch.service'
import { UserService } from './user.service'

/** People with an unseen smile no email has included yet, and no smile email today (UTC). */
function findCandidates(today: Date) {
  return prisma.profile.findMany({
    where: {
      ...statusFlags,
      isDatingActive: true,
      AND: [
        {
          user: {
            isActive: true,
            emailPreferences: { some: { scope: 'notifications', granted: true } },
          },
        },
        { likesReceived: { some: { emailedAt: null, seenAt: null, hiddenByRecipientAt: null } } },
        { likesReceived: { none: { emailedAt: { gte: today } } } },
      ],
    },
    include: {
      user: { include: { profile: { select: { publicName: true } }, ...emailPreferencesSelect } },
    },
  })
}

type Candidate = Awaited<ReturnType<typeof findCandidates>>[number]

/** Received smiles that no email has included and the recipient has not seen in the inbox. */
function findNewSmiles({ id }: Candidate) {
  const received = receivedLikesWhere(id)
  return prisma.likedProfile.findMany({
    where: {
      ...received,
      emailedAt: null,
      seenAt: null,
      // The sender may have been blocked or deactivated since smiling.
      from: { ...received.from, ...statusFlags, ...blocklistWhereClause(id) },
    },
    select: {
      id: true,
      isAnonymous: true,
      from: { select: { publicName: true } },
    },
  })
}

/**
 * Sends each recipient one email with the number of their new smiles: unseen, and
 * not in an earlier email.
 *
 * Order per recipient: dispatch first, then mark the smiles. If the marking
 * fails, the retry selects the recipient again; the email is dropped by its
 * jobId (see emailDispatcher.ts) and the smiles get marked.
 *
 * A failing recipient is logged and doesn't stop the others. The run then
 * throws, so that the job is retried.
 *
 * @returns the number of recipients emailed
 */
export async function sendSmileDigests(
  now: Date,
  onRecipient?: (profileId: string, count: number) => Promise<void> | void
): Promise<number> {
  const runDate = now.toISOString().slice(0, 10)
  const candidates = await findCandidates(new Date(runDate))
  let sent = 0
  let failed = 0

  for (const candidate of candidates) {
    try {
      const count = await sendDigest(candidate, runDate, now)
      if (!count) continue
      sent++
      await onRecipient?.(candidate.id, count)
    } catch (err) {
      failed++
      logger.error({ err, profileId: candidate.id, runDate }, 'smile digest failed')
    }
  }

  if (failed) throw new Error(`${failed} of ${candidates.length} smile digests failed`)
  return sent
}

/** @returns the number of smiles in the email, 0 if none was due */
async function sendDigest(candidate: Candidate, runDate: string, now: Date): Promise<number> {
  const smiles = await findNewSmiles(candidate)
  if (!smiles.length) return 0

  // Only a single, non-anonymous smile names its sender.
  const name = smiles.length === 1 && !smiles[0].isAnonymous ? smiles[0].from.publicName : undefined
  // The inbox lists named smiles. Anonymous ones link to the match queue instead.
  const redirect = smiles.every((s) => s.isAnonymous) ? '/matches' : '/inbox'
  const token = await UserService.getInstance().issueLoginToken(
    candidate.user.id,
    LOGIN_LINK_TTL_MS
  )
  const query = new URLSearchParams({ token, redirect })
  await notifierService.notifyLoadedUser(
    candidate.user,
    'new_like',
    { path: `/magic-link?${query}`, count: smiles.length, ...(name ? { name } : {}) },
    { dedupSuffix: runDate }
  )
  await prisma.likedProfile.updateMany({
    where: { id: { in: smiles.map((s) => s.id) } },
    data: { emailedAt: now },
  })
  return smiles.length
}
