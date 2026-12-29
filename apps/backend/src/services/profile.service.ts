import { prisma } from '@/lib/prisma'
import { Prisma } from '@prisma/client'

import { Profile, Image } from '@zod/generated'
import {
  type ProfileOptInSettings,
  type UpdateProfileOptInPayload,
  type UpdateProfileScopePayload,
} from '@zod/profile/profile.dto'
import {
  DbProfileWithContext,
  DbOwnerUpdateScalars,
  DbProfileWithImages,
  DatingEligibleProfileSchema,
  type ProfileUpdateInput,
} from '@zod/profile/profile.db'
import { mapToLocalizedUpserts } from '@/api/mappers/profile.mappers'
import { disablePair, lockMatchQueue } from '@/services/matchQueue.service'
import { computeHiddenFromResults } from '@/services/profileVisibility.service'
import {
  emailPreferencesSelect,
  setEmailPreferences,
  toEmailPreferences,
} from '@/services/emailPreference.service'
import {
  blockedContextInclude,
  conversationContextInclude,
  interactionContextInclude,
  profileImageInclude,
  tagsInclude,
} from '@/db/includes/profileIncludes'

/**
 * Set Profile.hasFace to whether any image in the profile's gallery has a face;
 * false when the gallery is empty. Callers run this at the end
 * of a transaction that holds the profile-gallery lock, so it reads the gallery
 * as committed by every earlier change.
 */
export async function syncProfileHasFace(
  tx: Prisma.TransactionClient,
  profileId: string
): Promise<void> {
  const withFace = await tx.imageAttachment.findFirst({
    where: { profileId, image: { hasFace: true } },
    select: { imageId: true },
  })
  const hasFace = withFace !== null
  await tx.profile.update({
    where: { id: profileId },
    data: {
      hasFace,
      isHiddenFromResults: await computeHiddenFromResults(tx, profileId, hasFace),
    },
  })
}

export class ProfileService {
  private static instance: ProfileService

  private constructor() {
    // Private constructor to prevent direct instantiation
  }

  public static getInstance(): ProfileService {
    if (!ProfileService.instance) {
      ProfileService.instance = new ProfileService()
    }
    return ProfileService.instance
  }

  // Public profile fetch — only the viewer-facing block check is included as
  // it gates 404 visibility. Viewer-relative interaction state (likes, hides,
  // conversations) lives behind the dedicated /interactions/context endpoint.
  // `includeRestricted` loads restricted gallery images too; the caller must then
  // map them with the viewer's eligibility (mapProfileToPublic) before responding.
  async getProfilePublicById(
    profileId: string,
    myProfileId: string,
    opts: { includeRestricted?: boolean } = {}
  ) {
    return prisma.profile.findUnique({
      where: { id: profileId },
      include: {
        ...tagsInclude(),
        ...profileImageInclude(opts),
        ...blockedContextInclude(myProfileId),
      },
    })
  }

  // Batch version of getProfilePublicById for the browse list. Profiles that
  // blocked the viewer are dropped here, matching the 404 on the single fetch.
  // `includeRestricted`: as for getProfilePublicById.
  async getProfilesPublicByIds(
    profileIds: string[],
    myProfileId: string,
    opts: { includeRestricted?: boolean } = {}
  ) {
    if (profileIds.length === 0) return []
    const rows = await prisma.profile.findMany({
      where: { id: { in: profileIds } },
      include: {
        ...tagsInclude(),
        ...profileImageInclude(opts),
        ...blockedContextInclude(myProfileId),
      },
    })
    return rows.filter((p) => p.blockedProfiles.length === 0)
  }

  // Interaction-context source fetch — only the viewer-relative relations
  // needed by mapInteractionContext. No tags/images/localized.
  async getInteractionContextSourceById(
    profileId: string,
    myProfileId: string
  ): Promise<DbProfileWithContext | null> {
    return prisma.profile.findUnique({
      where: { id: profileId },
      include: {
        ...interactionContextInclude(myProfileId),
        ...conversationContextInclude(myProfileId),
        ...blockedContextInclude(myProfileId),
      },
    }) as Promise<DbProfileWithContext | null>
  }

  async getProfileByUserId(userId: string): Promise<Profile | null> {
    return prisma.profile.findUnique({
      where: { userId },
    })
  }

  async getProfileById(profileId: string): Promise<Profile | null> {
    return prisma.profile.findUnique({
      where: { id: profileId },
    })
  }

  /**
   * getProfileCompleteByUserId fetches a complete profile including
   * localized fields tags, images identified by userId.
   * @param userId
   * @returns
   */
  async getProfileCompleteByUserId(userId: string): Promise<DbProfileWithImages | null> {
    return prisma.profile.findUnique({
      where: { userId },
      include: {
        ...tagsInclude(),
        ...profileImageInclude({ includeRestricted: true }),
      },
    })
  }

  async getProfileCompleteById(profileId: string): Promise<DbProfileWithImages | null> {
    return prisma.profile.findUnique({
      where: { id: profileId },
      include: {
        ...tagsInclude(),
        ...profileImageInclude({ includeRestricted: true }),
      },
    })
  }

  async getOptInSettingsByProfileId(profileId: string): Promise<ProfileOptInSettings | null> {
    const profile = await prisma.profile.findUnique({
      where: { id: profileId },
      select: { userId: true },
    })
    if (!profile) return null
    return this.readOptInSettings(prisma, profile.userId)
  }

  async updateOptInSettingsByUserId(
    tx: Prisma.TransactionClient,
    userId: string,
    { emailPreferences, isCallable, isPushNotificationEnabled }: UpdateProfileOptInPayload
  ): Promise<ProfileOptInSettings> {
    if (isCallable !== undefined) {
      await tx.profile.update({ where: { userId }, data: { isCallable } })
    }
    if (isPushNotificationEnabled !== undefined) {
      await tx.user.update({ where: { id: userId }, data: { isPushNotificationEnabled } })
    }
    if (emailPreferences) await setEmailPreferences(tx, userId, emailPreferences, 'settings')
    return this.readOptInSettings(tx, userId)
  }

  private async readOptInSettings(
    db: Prisma.TransactionClient,
    userId: string
  ): Promise<ProfileOptInSettings> {
    const user = await db.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        isPushNotificationEnabled: true,
        profile: { select: { isCallable: true } },
        ...emailPreferencesSelect,
      },
    })
    if (!user.profile) throw new Error(`Profile not found for userId: ${userId}`)
    return {
      isCallable: user.profile.isCallable,
      isPushNotificationEnabled: user.isPushNotificationEnabled,
      emailPreferences: toEmailPreferences(user.emailPreferences),
    }
  }

  /**
   * updateCompleteProfile updates a user's profile including related localized fields, tags, and images.
   * @param tx Prisma.TransactionClient - Prisma transaction client for atomic operations
   * @param locale  Used for returning the updated record with the correct localized fields.
   * @param userId
   * @param data
   * @returns
   */
  async updateCompleteProfile(
    tx: Prisma.TransactionClient,
    locale: string,
    userId: string,
    data: ProfileUpdateInput
  ): Promise<DbProfileWithImages> {
    // 1) Pull out complex parts
    const { tags, introSocialLocalized, introDatingLocalized, ...rest } = data

    // 2) Validate that the user has a profile
    const current = await tx.profile.findUnique({
      where: { userId },
    })

    if (!current) {
      throw new Error(`Profile not found for userId: ${userId}`)
    }

    const profileId = current.id

    // 3) Update tags using implicit many-to-many relation
    if (tags) {
      await tx.profile.update({
        where: { id: profileId },
        data: {
          tags: {
            set: [],
            connect: tags.map((tagId) => ({ id: tagId })),
          },
        },
      })
    }

    // 4) Handle localized fields
    const localizedPayload: Pick<
      ProfileUpdateInput,
      'introSocialLocalized' | 'introDatingLocalized'
    > = {
      introSocialLocalized,
      introDatingLocalized,
    }

    const localizedUpdates = mapToLocalizedUpserts(profileId, localizedPayload)

    for (const { locale, updates } of localizedUpdates) {
      await this.upsertLocalizedProfileText(tx, profileId, locale, updates)
    }

    // 5) Update all scalar fields
    const updated = await tx.profile.update({
      where: { userId },
      data: {
        ...rest,
        isActive: true, // TODO change this to isVisible when we have that field
        isHiddenFromResults: await computeHiddenFromResults(tx, profileId, current.hasFace),
      },
      include: {
        ...tagsInclude(),
        ...profileImageInclude({ includeRestricted: true }),
      },
    })
    return updated
  }

  async updateProfileScalars(userId: string, data: DbOwnerUpdateScalars) {
    return await prisma.profile.update({
      where: { userId },
      data: data,
    })
  }

  async upsertLocalizedProfileText(
    tx: Prisma.TransactionClient,
    profileId: string,
    locale: string,
    updates: Record<string, string>
  ) {
    await Promise.all(
      Object.entries(updates).map(([field, value]) =>
        tx.localizedProfileField.upsert({
          where: {
            profileId_field_locale: {
              profileId,
              field,
              locale,
            },
          },
          update: { value },
          create: {
            profileId,
            field,
            locale,
            value,
          },
        })
      )
    )
  }

  async updateScopes(
    userId: string,
    scopes: UpdateProfileScopePayload
  ): Promise<{
    id: string
    isDatingActive: boolean
    isSocialActive: boolean
    isActive: boolean
  } | null> {
    // When activating dating, verify the profile has all required dating fields
    if (scopes.isDatingActive) {
      const profile = await prisma.profile.findUnique({ where: { userId } })
      if (!profile) return null
      const result = DatingEligibleProfileSchema.safeParse({ ...profile, isDatingActive: true })
      if (!result.success) {
        const err = new Error(
          'Profile must complete dating onboarding before activating dating mode'
        )
        err.name = 'DatingEligibilityError'
        throw err
      }
    }

    const data: Prisma.ProfileUpdateInput = {
      isDatingActive: scopes.isDatingActive,
      // isActive is exported into the session for authorization checks
      // this is not currently modifiable by the user.
      // TODO expose this into a "take a break" mode in the GUI that deactivates the profile without deleting it.
      isActive: true,
    }

    try {
      return await prisma.profile.update({
        where: { userId },
        data,
        select: { id: true, isDatingActive: true, isSocialActive: true, isActive: true },
      })
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2025') {
        return null
      }
      throw err
    }
  }

  async addProfileTag(profileId: string, tagId: string): Promise<void> {
    await prisma.profile.update({
      where: { id: profileId },
      data: { tags: { connect: { id: tagId } } },
    })
  }

  async removeProfileTag(profileId: string, tagId: string): Promise<void> {
    await prisma.profile.update({
      where: { id: profileId },
      data: { tags: { disconnect: { id: tagId } } },
    })
  }

  async initializeProfiles(userId: string): Promise<Profile> {
    const existing = await prisma.profile.findUnique({
      where: { userId },
    })

    if (existing) {
      return existing
    }

    // Two concurrent callers can both pass the existence check, both enter the
    // transaction, and one will P2002 on Profile.userId @unique. Catch and re-read
    // so this method stays idempotent under concurrency — callers always get a
    // Profile back (with its trust flag, written by whichever caller won the race).
    try {
      return await prisma.$transaction(async (tx) => {
        const newProfile = await tx.profile.create({
          data: {
            userId,
            publicName: '',
          },
        })
        await tx.profileTrustFlag.create({
          data: {
            profileId: newProfile.id,
            reason: 'PROFILE_UNVETTED',
            evidence: '',
            flaggedBy: 'system:profile_create',
          },
        })
        return newProfile
      })
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const concurrent = await prisma.profile.findUnique({ where: { userId } })
        if (concurrent) return concurrent
      }
      throw err
    }
  }

  async blockProfile(blockingProfileId: string, blockedProfileId: string) {
    return prisma.$transaction(async (tx) => {
      await lockMatchQueue(tx)
      const profile = await tx.profile.update({
        where: { id: blockingProfileId },
        data: {
          blockedProfiles: {
            connect: { id: blockedProfileId },
          },
        },
      })
      await disablePair(tx, blockingProfileId, blockedProfileId)
      return profile
    })
  }

  async unblockProfile(blockingProfileId: string, blockedProfileId: string) {
    return prisma.profile.update({
      where: { id: blockingProfileId },
      data: {
        blockedProfiles: {
          disconnect: { id: blockedProfileId },
        },
      },
    })
  }

  async getVisibleProfiles(forProfileId: string) {
    const blockedIds = await prisma.profile.findUnique({
      where: { id: forProfileId },
      select: { blockedProfiles: { select: { id: true } } },
    })

    return prisma.profile.findMany({
      where: {
        id: {
          notIn: blockedIds?.blockedProfiles.map((p) => p.id) || [],
        },
        blockedByProfiles: {
          none: {
            id: forProfileId,
          },
        },
      },
    })
  }

  async canInteract(profileAId: string, profileBId: string): Promise<boolean> {
    const [aBlocksB, bBlocksA] = await Promise.all([
      prisma.profile.findFirst({
        where: {
          id: profileAId,
          blockedProfiles: { some: { id: profileBId } },
        },
      }),
      prisma.profile.findFirst({
        where: {
          id: profileBId,
          blockedProfiles: { some: { id: profileAId } },
        },
      }),
    ])

    return !(aBlocksB || bBlocksA)
  }

  async getBlockedProfiles(
    profileId: string
  ): Promise<{ id: string; publicName: string; profileImages: { image: Image }[] }[]> {
    const result = await prisma.profile.findUnique({
      where: { id: profileId },
      include: {
        blockedProfiles: {
          include: {
            ...profileImageInclude(),
          },
        },
      },
    })
    return result?.blockedProfiles ?? []
  }
}
