import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import {
  editableContentWhere,
  publicContentWhere,
  viewableContentWhere,
} from '@/db/includes/userContentWhere'
import { blocklistWhereClause } from '@/db/includes/blocklistWhereClause'
import { notBlockedUserWhere } from '@/db/includes/notBlockedUserWhere'
import { notPastEventWhere } from '@/db/includes/notPastEventWhere'
import { profileImageInclude, userContentTagsInclude } from '@/db/includes/profileIncludes'
import { TagService } from './tag.service'
import { encodeAdminContentCursor, type AdminContentQuery } from '@zod/admin/content.dto'
import type { BaseUserContentPayload, ContentKind } from '@shared/zod/userContent/userContent.dto'

/**
 * Hard cap for cluster-index hydration. Not pagination — bounds the in-memory
 * Supercluster index size, which is rebuilt per (profile, tags, kinds) cache key.
 */
const CLUSTER_INDEX_LIMIT = 500

/**
 * Required shape for paginated list reads. Every field that drives behavior
 * is non-optional: `limit`/`offset` come from Zod-defaulted parsed query;
 * `includeInvisible` forces every call site to declare its visibility intent
 * (public read = false, owner read = true). `kind` stays optional because
 * it's a filter, not a behavior switch.
 */
export interface ListOptions {
  limit: number
  offset: number
  includeInvisible: boolean
  kind?: ContentKind
}

export interface BoundsBox {
  south: number
  north: number
  west: number
  east: number
}

export const userContentImagesInclude = {
  images: {
    include: { image: true },
    orderBy: { position: 'asc' },
  },
} as const satisfies Prisma.UserContentInclude

const profileSummaryInclude = {
  postedBy: { include: profileImageInclude() },
  ...userContentImagesInclude,
  ...userContentTagsInclude,
} as const

/**
 * `profileSummaryInclude` minus the tag subtree, for reads that never
 * serialize `row.tags`: `findByIdMetadata` (result used only for kind/owner
 * before re-fetching per-kind) and `findAllWithLocation` (cluster index reads
 * poster summary only and builds GeoJSON by hand). Loading tags + all their
 * translations for these — up to `CLUSTER_INDEX_LIMIT` rows per index rebuild —
 * would be discarded work.
 */
const contentSummaryInclude = {
  postedBy: { include: profileImageInclude() },
  ...userContentImagesInclude,
} as const

const hydratedContentInclude = {
  post: true,
  event: true,
  community: true,
  postedBy: { include: profileImageInclude() },
  ...userContentImagesInclude,
  ...userContentTagsInclude,
} as const

/** The active admin block, limited to what the author may read. Not for public reads. */
export const activeModerationInclude = {
  moderationFlags: {
    where: { clearedAt: null },
    select: { reason: true, flaggedAt: true },
  },
} as const satisfies Prisma.UserContentInclude

const ownerContentInclude = {
  ...hydratedContentInclude,
  ...activeModerationInclude,
} as const

const moderationListInclude = {
  postedBy: { select: { id: true, publicName: true } },
  event: { select: { venue: true } },
  community: { select: { description: true, contactUrl: true, contactEmail: true } },
  ...userContentImagesInclude,
  ...activeModerationInclude,
} as const

export type UserContentMetadataRow = Prisma.UserContentGetPayload<{
  include: typeof profileSummaryInclude
}>

export type ContentSummaryRow = Prisma.UserContentGetPayload<{
  include: typeof contentSummaryInclude
}>

export type HydratedContentRow = Prisma.UserContentGetPayload<{
  include: typeof hydratedContentInclude
}>

export type OwnerContentRow = Prisma.UserContentGetPayload<{
  include: typeof ownerContentInclude
}>

export type ModerationContentRow = Prisma.UserContentGetPayload<{
  include: typeof moderationListInclude
}>

export class UserContentService {
  private static instance: UserContentService

  protected constructor() {}

  static getInstance(): UserContentService {
    if (!UserContentService.instance) {
      UserContentService.instance = new UserContentService()
    }
    return UserContentService.instance
  }

  async findFeed(opts: ListOptions): Promise<UserContentMetadataRow[]> {
    return prisma.userContent.findMany({
      where: {
        ...publicContentWhere,
        kind: opts.kind,
        postedBy: notBlockedUserWhere,
      },
      include: profileSummaryInclude,
      orderBy: { createdAt: 'desc' },
      take: opts.limit,
      skip: opts.offset,
    })
  }

  async findInBounds(
    box: BoundsBox,
    opts: { limit?: number; kinds: ContentKind[] }
  ): Promise<UserContentMetadataRow[]> {
    return prisma.userContent.findMany({
      where: {
        ...publicContentWhere,
        kind: { in: opts.kinds },
        lat: { gte: box.south, lte: box.north },
        lon: { gte: box.west, lte: box.east },
        postedBy: notBlockedUserWhere,
        ...notPastEventWhere(),
      },
      include: profileSummaryInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: opts.limit ?? 50,
    })
  }

  async findNearby(
    lat: number,
    lon: number,
    radiusKm: number,
    opts: ListOptions
  ): Promise<UserContentMetadataRow[]> {
    // Approximate bounding-box prefilter (1 deg lat ≈ 111 km).
    const dLat = radiusKm / 111
    const dLon = radiusKm / (111 * Math.cos((lat * Math.PI) / 180))
    return prisma.userContent.findMany({
      where: {
        ...publicContentWhere,
        kind: opts.kind,
        lat: { gte: lat - dLat, lte: lat + dLat },
        lon: { gte: lon - dLon, lte: lon + dLon },
        postedBy: notBlockedUserWhere,
      },
      include: profileSummaryInclude,
      orderBy: { createdAt: 'desc' },
      take: opts.limit,
      skip: opts.offset,
    })
  }

  async findByProfileId(
    profileId: string,
    opts: Omit<ListOptions, 'includeInvisible'>
  ): Promise<HydratedContentRow[]> {
    return prisma.userContent.findMany({
      where: {
        postedById: profileId,
        ...publicContentWhere,
        kind: opts.kind,
      },
      include: hydratedContentInclude,
      orderBy: { createdAt: 'desc' },
      take: opts.limit,
      skip: opts.offset,
    })
  }

  /**
   * Owner-scoped fully-hydrated lookup: eagerly joins every kind-specific
   * content row so callers receive the full discriminated payload in a single
   * query. The set of joined kinds is governed by `hydratedContentInclude` —
   * every new content kind must be added there so `GET /api/content/me` and
   * `GET /api/content/profile/:profileId` keep returning complete lists.
   */
  async findByProfileIdOwner(
    profileId: string,
    opts: Omit<ListOptions, 'includeInvisible'>
  ): Promise<OwnerContentRow[]> {
    return prisma.userContent.findMany({
      where: {
        postedById: profileId,
        isDeleted: false,
        kind: opts.kind,
      },
      include: ownerContentInclude,
      orderBy: { createdAt: 'desc' },
      take: opts.limit,
      skip: opts.offset,
    })
  }

  async findByIdMetadata(id: string, viewerProfileId: string): Promise<ContentSummaryRow | null> {
    return prisma.userContent.findFirst({
      where: {
        id,
        ...viewableContentWhere(viewerProfileId),
      },
      include: contentSummaryInclude,
    })
  }

  /**
   * Admin list: everything not deleted, whatever its author's visibility setting.
   * Pages by cursor, because members add and delete content while the admin scrolls.
   */
  async listForModeration(
    query: AdminContentQuery
  ): Promise<{ rows: ModerationContentRow[]; total: number; nextCursor: string | null }> {
    const where: Prisma.UserContentWhereInput = {
      isDeleted: false,
      kind: query.kind,
      ...(query.status === 'all' ? {} : { isModerated: query.status === 'blocked' }),
    }
    const { cursor, pageSize } = query
    const afterCursor: Prisma.UserContentWhereInput = cursor
      ? {
          OR: [
            { createdAt: { lt: cursor.createdAt } },
            { createdAt: cursor.createdAt, id: { gt: cursor.id } },
          ],
        }
      : {}
    const [found, total] = await Promise.all([
      prisma.userContent.findMany({
        where: { ...where, ...afterCursor },
        include: moderationListInclude,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: pageSize + 1, // the extra row only tells whether there is a next page
      }),
      prisma.userContent.count({ where }),
    ])
    const rows = found.slice(0, pageSize)
    const nextCursor = found.length > pageSize ? encodeAdminContentCursor(rows[pageSize - 1]) : null
    return { rows, total, nextCursor }
  }

  async existsNotDeleted(id: string): Promise<boolean> {
    const row = await prisma.userContent.findFirst({
      where: { id, isDeleted: false },
      select: { id: true },
    })
    return row !== null
  }

  async softDelete(id: string, profileId: string): Promise<{ id: string } | null> {
    const result = await prisma.userContent.updateMany({
      where: { id, ...editableContentWhere(profileId) },
      data: { isDeleted: true },
    })
    return result.count === 1 ? { id } : null
  }

  async setVisibility(
    id: string,
    profileId: string,
    isVisible: boolean
  ): Promise<{ id: string } | null> {
    const result = await prisma.userContent.updateMany({
      where: { id, ...editableContentWhere(profileId) },
      data: { isVisible },
    })
    return result.count === 1 ? { id } : null
  }

  /**
   * Coerces the shared write-side fields from a Zod-parsed payload into the
   * Prisma `UserContentCreateInput` scalar slice. `.nullable().optional()`
   * Zod fields produce `string | null | undefined`; Prisma's CreateInput
   * (under exactOptionalPropertyTypes) demands `string | null`, so each
   * nullable field is `?? null`-coerced once here. Subclasses spread the
   * result and add their own augmentation (kind, postedById, kind-specific content).
   */
  protected baseCreateData(data: BaseUserContentPayload) {
    return {
      content: data.content,
      country: data.country ?? null,
      cityName: data.cityName ?? null,
      lat: data.lat ?? null,
      lon: data.lon ?? null,
    }
  }

  /**
   * Validates a create payload's tag ids and shapes them as a nested
   * `connect`, ready to spread into `tx.userContent.create`'s data. Returns
   * an empty object when the caller supplied no tags, so the spread is a
   * no-op rather than an explicit empty relation write.
   */
  protected async tagConnectTx(
    tx: Prisma.TransactionClient,
    tagIds: string[] | undefined
  ): Promise<Pick<Prisma.UserContentCreateInput, 'tags'> | Record<string, never>> {
    if (!tagIds || tagIds.length === 0) return {}
    const ids = await TagService.getInstance().resolveAttachableTagIdsTx(tx, tagIds)
    return { tags: { connect: ids.map((id) => ({ id })) } }
  }

  /**
   * Replaces the tag set on an existing row. `set` alone is a full
   * replacement, so an empty list clears the tags and an omitted `tagIds`
   * leaves them untouched.
   *
   * This is a separate statement from `updateBaseScalars` because that gate
   * uses `updateMany`, whose `data` accepts scalar updates only — nested
   * relation writes are not expressible there. Running it unguarded is safe:
   * callers invoke it only after `updateBaseScalars` has already proven
   * ownership and kind inside the same transaction.
   */
  protected async setTagsTx(
    tx: Prisma.TransactionClient,
    id: string,
    tagIds: string[] | undefined
  ): Promise<void> {
    if (tagIds === undefined) return
    const ids = await TagService.getInstance().resolveAttachableTagIdsTx(tx, tagIds)
    await tx.userContent.update({
      where: { id },
      data: { tags: { set: ids.map((tagId) => ({ id: tagId })) } },
    })
  }

  /**
   * Atomically gates a UserContent scalar update on ownership, kind and moderation.
   * Used by per-kind services (PostService, EventService) inside a tx that
   * also writes to the kind-specific content table. Always bumps
   * updatedAt so content-only edits still register on the base row.
   * Returns true if the row was matched and updated, false otherwise.
   */
  protected async updateBaseScalars(
    tx: Prisma.TransactionClient,
    id: string,
    profileId: string,
    kind: ContentKind,
    scalars: Omit<Prisma.UserContentUpdateInput, 'updatedAt'>
  ): Promise<boolean> {
    const result = await tx.userContent.updateMany({
      where: { id, kind, ...editableContentWhere(profileId) },
      data: { ...scalars, updatedAt: new Date() },
    })
    return result.count === 1
  }

  async findAllWithLocation(
    viewerProfileId: string,
    kinds: ContentKind[]
  ): Promise<ContentSummaryRow[]> {
    return prisma.userContent.findMany({
      where: {
        ...publicContentWhere,
        lat: { not: null },
        lon: { not: null },
        postedBy: { ...blocklistWhereClause(viewerProfileId), ...notBlockedUserWhere },
        kind: { in: kinds },
        ...notPastEventWhere(),
      },
      include: contentSummaryInclude,
      orderBy: { createdAt: 'desc' },
      take: CLUSTER_INDEX_LIMIT,
    })
  }
}
