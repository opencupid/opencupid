import type { Prisma } from '@prisma/client'
import { appConfig } from '@/lib/appconfig'
import { logger } from '@/lib/logger'
import { prisma } from '@/lib/prisma'
import { emailPreferencesSelect } from './emailPreference.service'
import { markEmailed } from './matchQueue.service'
import { LOGIN_LINK_TTL_MS } from './nearbyDigest.service'
import { notifierService } from './notifier.service'
import { statusFlags } from './profileMatch.service'
import { UserService } from './user.service'

/** Fewer new candidates than this is not worth an email. */
export const MIN_NEW_CANDIDATES = 3
/** At least this many UTC calendar days from one email to the next to the same person. */
export const MIN_DAYS_BETWEEN = 7

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Offered candidates the viewer has not heard of. One brought back by a smile
 * is left out: the smile was seen in the inbox or is covered by the smile digest.
 */
const newCandidateWhere = {
  isEligible: true,
  closedAt: null,
  shownAt: null,
  emailedAt: null,
  reopenedAt: null,
} satisfies Prisma.MatchQueueEntryWhereInput

async function findRecipients(now: Date, profileIds?: string[]) {
  // Whole dates, not times: a run that starts a little earlier than last week's
  // must not skip everyone for another day.
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const tooRecentFrom = new Date(today - (MIN_DAYS_BETWEEN - 1) * DAY_MS)
  const profiles = await prisma.profile.findMany({
    where: {
      ...statusFlags,
      // Undefined conditions are ignored.
      id: { in: profileIds, not: appConfig.ADMIN_PROFILE_ID },
      isDatingActive: true,
      matchQueue: { none: { emailedAt: { gte: tooRecentFrom } } },
      AND: [
        {
          user: {
            isActive: true,
            emailPreferences: { some: { scope: 'reminders', granted: true } },
          },
        },
      ],
    },
    include: {
      user: { include: { profile: { select: { publicName: true } }, ...emailPreferencesSelect } },
      matchQueue: { where: newCandidateWhere, select: { candidateId: true } },
    },
  })
  return profiles
    .map((p) => ({
      id: p.id,
      user: p.user,
      candidateIds: p.matchQueue.map((entry) => entry.candidateId),
    }))
    .filter((r) => r.candidateIds.length >= MIN_NEW_CANDIDATES)
}

type Recipient = Awaited<ReturnType<typeof findRecipients>>[number]

export interface MatchQueueDigestRun {
  /** YYYY-MM-DD; part of each email's dispatch key so a same-day rerun sends nothing twice. */
  runDate: string
  now?: Date
  /** Report who would qualify without sending or writing anything. */
  dryRun?: boolean
  /** Only consider these profiles; they still have to qualify. */
  profileIds?: string[]
  onRecipient?: (profileId: string, count: number) => Promise<void> | void
}

/**
 * Email people with dating on about new candidates in their match queue. Emails
 * go on the rate-limited bulk queue.
 *
 * Order per recipient: dispatch first, then mark the counted entries. If the
 * marking fails, a same-day rerun selects the recipient again; the email is
 * dropped by its jobId (completed jobs are kept for a day, see
 * emailDispatcher.ts) and the entries get marked.
 *
 * A failing recipient is logged and doesn't stop the others. The run then throws,
 * so that the job is retried; recipients already marked no longer qualify.
 *
 * @returns the number of qualifying recipients
 */
export async function sendMatchQueueDigests({
  runDate,
  now = new Date(),
  dryRun = false,
  profileIds,
  onRecipient,
}: MatchQueueDigestRun): Promise<number> {
  const recipients = await findRecipients(now, profileIds)
  let failed = 0

  for (const recipient of recipients) {
    try {
      if (!dryRun) await sendDigest(recipient, runDate, now)
      await onRecipient?.(recipient.id, recipient.candidateIds.length)
    } catch (err) {
      failed++
      logger.error({ err, profileId: recipient.id, runDate }, 'match queue digest failed')
    }
  }

  if (failed) throw new Error(`${failed} of ${recipients.length} match queue digests failed`)
  return recipients.length
}

async function sendDigest({ id, user, candidateIds }: Recipient, runDate: string, now: Date) {
  const token = await UserService.getInstance().issueLoginToken(user.id, LOGIN_LINK_TTL_MS)
  const query = new URLSearchParams({ token, redirect: '/matches' })
  await notifierService.notifyLoadedUser(
    user,
    'match_queue_digest',
    { path: `/magic-link?${query}`, count: candidateIds.length },
    { dedupSuffix: runDate }
  )
  await markEmailed(id, candidateIds, now)
}
