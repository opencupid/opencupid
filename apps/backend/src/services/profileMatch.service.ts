import { prisma } from '../lib/prisma'

import {
  type DatingEligibleProfile,
  type DbProfileWithImages,
  DatingEligibleProfileSchema,
} from '@zod/profile/profile.db'

import { blocklistWhereClause } from '@/db/includes/blocklistWhereClause'
import { notBlockedUserWhere } from '@/db/includes/notBlockedUserWhere'
import { profileImageInclude, tagsInclude } from '@/db/includes/profileIncludes'
import { type Prisma } from '@prisma/client'
import { calculateAge } from '@zod/match/filters.form'

export type OrderBy =
  | Prisma.Enumerable<Prisma.ProfileOrderByWithRelationInput>
  | Prisma.ProfileOrderByWithRelationInput

const defaultOrderBy: OrderBy = {
  updatedAt: 'desc',
}

/** Profiles that count as members: active, onboarded and not admin-blocked. */
export const statusFlags = {
  isActive: true,
  isOnboarded: true,
  ...notBlockedUserWhere,
} satisfies Prisma.ProfileWhereInput

/** Social profiles placed on the map, before the hidden-from-results rule. */
const socialOnMapWhere = {
  ...statusFlags,
  isSocialActive: true,
  lat: { not: null },
  lon: { not: null },
} satisfies Prisma.ProfileWhereInput

/**
 * Profiles that browse shows on the social map to other people. Shared with
 * the nearby signups digest so the email only counts people the user can find.
 * Combine with blocklistWhereClause(viewerId) for a specific viewer.
 */
export const socialVisibleWhere = {
  ...socialOnMapWhere,
  isHiddenFromResults: false,
} satisfies Prisma.ProfileWhereInput

export class ProfileMatchService {
  async findNewProfilesAnywhere(
    profileId: string,
    orderBy: OrderBy = defaultOrderBy,
    take: number = 10,
    skip: number = 0
  ): Promise<DbProfileWithImages[]> {
    const profiles = await prisma.profile.findMany({
      where: {
        ...statusFlags,
        isSocialActive: true,
        id: {
          not: profileId,
        },
        ...blocklistWhereClause(profileId),
      },
      include: {
        ...tagsInclude(),
        ...profileImageInclude(),
      },
      take: take,
      skip: skip,
      orderBy: orderBy,
    })

    return profiles
  }

  private static instance: ProfileMatchService

  private constructor() {}

  public static getInstance(): ProfileMatchService {
    if (!ProfileMatchService.instance) {
      ProfileMatchService.instance = new ProfileMatchService()
    }
    return ProfileMatchService.instance
  }

  /**
   * Fetches all social profiles with a location, optionally filtered by tagIds.
   * Used by ClusterService.buildIndex to seed the supercluster index.
   *
   * The viewer's own profile is intentionally NOT excluded — the frontend
   * empty-state logic in `useProfilesViewModel.isNoOneAround` relies on the
   * viewer being present in the cluster results to detect "I'm alone on
   * the map" and render the NoResultsCTA. That also applies to a viewer whose
   * own profile is hidden from results.
   */
  async findSocialProfilesWithLocation(
    profileId: string,
    tagIds: string[] = [],
    orderBy: OrderBy = defaultOrderBy
  ): Promise<DbProfileWithImages[]> {
    const tagFilter = tagIds.length ? { tags: { some: { id: { in: tagIds } } } } : {}

    return await prisma.profile.findMany({
      where: {
        ...socialOnMapWhere,
        OR: [{ id: profileId }, { isHiddenFromResults: false }],
        ...tagFilter,
        ...blocklistWhereClause(profileId),
      },
      include: {
        ...tagsInclude(),
        // ClusterService.buildIndex applies the restriction rule per profile.
        ...profileImageInclude({ includeRestricted: true }),
      },
      take: 500,
      orderBy,
    })
  }

  async findMutualMatchesFor(
    profileId: string,
    orderBy: OrderBy = defaultOrderBy,
    take: number = 10,
    skip: number = 0
  ): Promise<DbProfileWithImages[]> {
    const raw = await prisma.profile.findUnique({
      where: { id: profileId },
    })
    const parsed = DatingEligibleProfileSchema.safeParse(raw)
    if (!parsed.success) return []

    const profile = parsed.data
    const myAge = calculateAge(profile.birthday)
    const hasKids = profile.prefKids.length > 0 ? { hasKids: { in: profile.prefKids } } : {}

    return prisma.profile.findMany({
      where: {
        ...statusFlags,
        isDatingActive: true,
        id: { not: profile.id },
        ...blocklistWhereClause(profileId),
        birthday: birthdayRangeForAgePrefs(profile.prefAgeMin, profile.prefAgeMax),
        gender: { in: profile.prefGender },
        ...hasKids,
        prefAgeMin: { lte: myAge + AGE_TOLERANCE },
        prefAgeMax: { gte: myAge - AGE_TOLERANCE },
        prefGender: { hasSome: [profile.gender] },
        prefKids: profile.hasKids ? { hasSome: [profile.hasKids] } : undefined,
      },
      include: {
        ...tagsInclude(),
        ...profileImageInclude(),
      },
      take,
      skip,
      orderBy,
    })
  }

  async findMutualMatchIds(profileId: string): Promise<string[]> {
    const matches = await this.findMutualMatchesFor(profileId, { updatedAt: 'desc' }, 1000, 0)
    return matches.map((p) => p.id)
  }

  /** Pass `db` to check inside a transaction. */
  async areProfilesMutuallyCompatible(
    aId: string,
    bId: string,
    db: Prisma.TransactionClient = prisma
  ): Promise<boolean> {
    const rows = await db.profile.findMany({
      where: { id: { in: [aId, bId] } },
    })
    const a = DatingEligibleProfileSchema.safeParse(rows[0])
    const b = DatingEligibleProfileSchema.safeParse(rows[1])
    if (!a.success || !b.success) return false

    return areMutuallyCompatible(a.data, b.data)
  }
}

/** Whether each profile fits the other's age, gender and kids preferences. */
export function areMutuallyCompatible(a: DatingEligibleProfile, b: DatingEligibleProfile): boolean {
  return acceptsCandidate(a, b) && acceptsCandidate(b, a)
}

function acceptsCandidate(viewer: DatingEligibleProfile, candidate: DatingEligibleProfile) {
  return (
    isAgeCompatible(calculateAge(candidate.birthday), viewer.prefAgeMin, viewer.prefAgeMax) &&
    viewer.prefGender.includes(candidate.gender) &&
    (viewer.prefKids.length === 0 ||
      (candidate.hasKids != null && viewer.prefKids.includes(candidate.hasKids)))
  )
}

export function subtractYears(date: Date, years: number): Date {
  const d = new Date(date)
  d.setFullYear(d.getFullYear() - years)
  return d
}

/**
 * ±3 year tolerance on age preference boundaries, so candidates just outside
 * the stated range still surface as matches. Must be applied symmetrically in
 * both directions to avoid one-way matches.
 */
const AGE_TOLERANCE = 3

/** Candidate ages (inclusive) accepted by an age preference range, tolerance applied. */
function acceptedAgeRange(prefAgeMin: number, prefAgeMax: number) {
  return { minAge: prefAgeMin - AGE_TOLERANCE, maxAge: prefAgeMax + AGE_TOLERANCE }
}

/** Check whether `candidateAge` falls within the viewer's age preference range (with tolerance). */
export function isAgeCompatible(
  candidateAge: number,
  prefAgeMin: number,
  prefAgeMax: number
): boolean {
  const { minAge, maxAge } = acceptedAgeRange(prefAgeMin, prefAgeMax)
  return candidateAge >= minAge && candidateAge <= maxAge
}

/**
 * Birthday filter selecting exactly the candidates `isAgeCompatible` accepts.
 * Someone stays `maxAge` years old until the day they turn `maxAge + 1`,
 * hence the exclusive lower bound one year further back.
 */
export function birthdayRangeForAgePrefs(
  prefAgeMin: number,
  prefAgeMax: number,
  today: Date = new Date()
): { gt: Date; lte: Date } {
  const { minAge, maxAge } = acceptedAgeRange(prefAgeMin, prefAgeMax)
  return {
    gt: subtractYears(today, maxAge + 1),
    lte: subtractYears(today, minAge),
  }
}
