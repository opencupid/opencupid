import { type Prisma } from '@prisma/client'

/**
 * Who may see or change a UserContent row. Every query for member-facing reads
 * and author writes spreads one of these, so deletion, the author's own
 * visibility switch and admin moderation are always applied together.
 *
 * search.service.ts uses raw SQL and repeats publicContentWhere there; keep the
 * two in sync. Authors blocked at account level are a separate filter
 * (notBlockedUserWhere).
 */

/** What anyone may see. */
export const publicContentWhere = {
  isDeleted: false,
  isVisible: true,
  isModerated: false,
} satisfies Prisma.UserContentWhereInput

/** What one viewer may open: anything public, plus their own hidden or moderated items. */
export const viewableContentWhere = (viewerProfileId: string) =>
  ({
    isDeleted: false,
    OR: [{ postedById: viewerProfileId }, publicContentWhere],
  }) satisfies Prisma.UserContentWhereInput

/** What its author may still change. */
export const editableContentWhere = (profileId: string) =>
  ({
    postedById: profileId,
    isDeleted: false,
    isModerated: false,
  }) satisfies Prisma.UserContentWhereInput
