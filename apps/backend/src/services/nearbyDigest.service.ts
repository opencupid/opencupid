import { prisma } from '@/lib/prisma'
import { haversineKm } from '@shared/maps'
import { blocklistWhereClause } from '@/db/includes/blocklistWhereClause'
import { notBlockedUserWhere } from '@/db/includes/notBlockedUserWhere'
import { socialVisibleWhere } from './profileMatch.service'
import { notifierService } from './notifier.service'
import { emailPreferencesSelect } from './emailPreference.service'
import { UserService } from './user.service'

/** A profile counts as dormant once this long has passed since its last visit or last digest. */
export const DORMANT_DAYS = 30
/** New profiles within this straight-line distance count as nearby. */
export const RADIUS_KM = 25
/** Fewer new nearby profiles than this is not worth an email. */
export const MIN_NEW_PROFILES = 3
/** At most this many digests between two visits; a visit resets the count. */
export const MAX_SENDS_PER_SPELL = 3
/**
 * The email signs its recipient in, since a dormant user's session has expired.
 * Most returning recipients came back within three days of the email.
 */
export const LOGIN_LINK_TTL_MS = 72 * 60 * 60 * 1000

const DAY_MS = 24 * 60 * 60 * 1000
const KM_PER_DEGREE_LAT = 111

/** Each email only counts people who joined after the last visit and the last digest. */
export function referenceTime(lastSeenAt: Date, sentAts: Date[]): Date {
  return new Date(Math.max(lastSeenAt.getTime(), ...sentAts.map((d) => d.getTime())))
}

/** Digests sent since the last visit. */
export function sendsThisSpell(lastSeenAt: Date, sentAts: Date[]): number {
  return sentAts.filter((d) => d > lastSeenAt).length
}

/** A lat/lon box around a point that contains every point within `km`; uses the (lat, lon) index. */
export function boundingBox(lat: number, lon: number, km: number) {
  const dLat = km / KM_PER_DEGREE_LAT
  const dLon = km / (KM_PER_DEGREE_LAT * Math.cos((lat * Math.PI) / 180))
  return {
    lat: { gte: lat - dLat, lte: lat + dLat },
    lon: { gte: lon - dLon, lte: lon + dLon },
  }
}

/**
 * The browse grid listing the people the digest counted: the digest's area as
 * `bbox=w,s,e,n` in the grid's format (useGridUrlSync.formatBbox), so the map
 * opens on it, and `since`, so the grid shows only profiles created after it.
 */
export function gridPath(lat: number, lon: number, since: Date): string {
  const { lat: la, lon: lo } = boundingBox(lat, lon, RADIUS_KM)
  const bbox = [lo.gte, la.gte, lo.lte, la.lte].map((n) => n.toFixed(4)).join(',')
  // Plain commas and colons, as the grid writes them; the outer link encodes the path once.
  return `/browse/grid?bbox=${bbox}&since=${since.toISOString()}`
}

async function findDormantRecipients(now: Date, profileIds?: string[]) {
  const dormantBefore = new Date(now.getTime() - DORMANT_DAYS * DAY_MS)
  const profiles = await prisma.profile.findMany({
    where: {
      ...(profileIds ? { id: { in: profileIds } } : {}),
      isActive: true,
      isOnboarded: true,
      // The email points at the browse grid, which needs the social side on.
      isSocialActive: true,
      lat: { not: null },
      lon: { not: null },
      AND: [
        notBlockedUserWhere,
        {
          user: {
            isActive: true,
            emailPreferences: { some: { scope: 'reminders', granted: true } },
          },
        },
      ],
      // Cheap prefilter: the dormancy rule below only ever adds to this one.
      activitySummary: { lastSeenAt: { lt: dormantBefore } },
    },
    include: {
      user: { include: { profile: { select: { publicName: true } }, ...emailPreferencesSelect } },
      activitySummary: { select: { lastSeenAt: true } },
      nearbySignupNotifications: {
        select: { sentAt: true },
        orderBy: { sentAt: 'desc' },
        take: MAX_SENDS_PER_SPELL,
      },
    },
  })

  return profiles.flatMap((p) => {
    const lastSeenAt = p.activitySummary?.lastSeenAt
    if (!lastSeenAt || p.lat === null || p.lon === null) return []
    const sentAts = p.nearbySignupNotifications.map((n) => n.sentAt)
    // A digest counts as contact: the next one waits out the dormancy window again.
    if (referenceTime(lastSeenAt, sentAts) >= dormantBefore) return []
    if (sendsThisSpell(lastSeenAt, sentAts) >= MAX_SENDS_PER_SPELL) return []
    return [
      { id: p.id, lat: p.lat, lon: p.lon, user: p.user, since: referenceTime(lastSeenAt, sentAts) },
    ]
  })
}

type Recipient = Awaited<ReturnType<typeof findDormantRecipients>>[number]

/** Ids of profiles browse would show this recipient, created after `since`, within RADIUS_KM. */
async function newProfilesNear(recipient: Recipient): Promise<string[]> {
  const candidates = await prisma.profile.findMany({
    where: {
      ...socialVisibleWhere,
      ...blocklistWhereClause(recipient.id),
      id: { not: recipient.id },
      createdAt: { gt: recipient.since },
      // Replaces the filter's lat/lon not-null checks; a range excludes nulls too.
      ...boundingBox(recipient.lat, recipient.lon, RADIUS_KM),
    },
    select: { id: true, lat: true, lon: true },
  })
  return candidates
    .filter((c) => c.lat !== null && c.lon !== null)
    .filter((c) => haversineKm(recipient, { lat: c.lat!, lon: c.lon! }) <= RADIUS_KM)
    .map((c) => c.id)
}

export interface NearbyDigestRun {
  /** YYYY-MM-DD; part of each email's dispatch key so a same-day rerun sends nothing twice. */
  runDate: string
  now?: Date
  /** Log who would qualify without sending or writing anything. */
  dryRun?: boolean
  /** Only consider these profiles; they still have to qualify. */
  profileIds?: string[]
  onRecipient?: (profileId: string, newCount: number) => Promise<void> | void
  /** Called after each dormant profile is checked, whether or not it qualified. */
  onProgress?: (checked: number, total: number) => Promise<void> | void
}

/**
 * Email dormant profiles about people who joined nearby since their last
 * visit or last digest. Emails go on the rate-limited bulk queue.
 *
 * Order per recipient: dispatch first, then the log row. If the job dies in
 * between, a same-day rerun selects the profile again; the email is dropped
 * by its jobId (completed jobs are kept for a day, see emailDispatcher.ts)
 * and the row gets written.
 *
 * @returns the number of qualifying recipients
 */
export async function sendNearbyDigests({
  runDate,
  now = new Date(),
  dryRun = false,
  profileIds,
  onRecipient,
  onProgress,
}: NearbyDigestRun): Promise<number> {
  const recipients = await findDormantRecipients(now, profileIds)
  let qualified = 0

  for (const [i, recipient] of recipients.entries()) {
    if (await digestFor(recipient, runDate, dryRun, onRecipient)) qualified++
    await onProgress?.(i + 1, recipients.length)
  }

  return qualified
}

/** @returns whether the recipient qualified */
async function digestFor(
  recipient: Recipient,
  runDate: string,
  dryRun: boolean,
  onRecipient: NearbyDigestRun['onRecipient']
): Promise<boolean> {
  const newProfileIds = await newProfilesNear(recipient)
  if (newProfileIds.length < MIN_NEW_PROFILES) return false

  if (!dryRun) {
    // A same-day rerun reuses the still-valid token, so the email that the
    // dispatcher dedups away and the one already delivered carry the same link.
    const token = await UserService.getInstance().issueLoginToken(
      recipient.user.id,
      LOGIN_LINK_TTL_MS
    )
    const query = new URLSearchParams({
      token,
      redirect: gridPath(recipient.lat, recipient.lon, recipient.since),
    })
    await notifierService.notifyLoadedUser(
      recipient.user,
      'nearby_digest',
      { path: `/magic-link?${query}`, count: newProfileIds.length },
      { dedupSuffix: runDate }
    )
    await prisma.nearbySignupNotification.create({
      data: { profileId: recipient.id, newCount: newProfileIds.length, newProfileIds },
    })
  }
  await onRecipient?.(recipient.id, newProfileIds.length)
  return true
}
