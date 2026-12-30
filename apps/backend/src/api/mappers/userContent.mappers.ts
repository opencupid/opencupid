import type {
  HydratedContentRow,
  OwnerContentRow,
  UserContentMetadataRow,
} from '@/services/userContent.service'
import { mapProfileSummary } from './profile.mappers'
import { extractLocation } from './location.mappers'
import { toPublicImage } from './image.mappers'
import type { UserContentMetadata } from '@zod/userContent/userContent.dto'
import type { OwnerUserContent, PublicUserContent } from '@zod/userContent/publicContent.dto'
import { mapDbPostToOwner, mapDbPostToPublic } from './post.mappers'
import { mapDbEventToOwner, mapDbEventToPublic } from './event.mappers'
import { mapDbCommunityToOwner, mapDbCommunityToPublic } from './community.mappers'
import { mapTagsTranslated } from './tag.mappers'
import type { MapperContext } from './context'

export function mapUserContentMetadata(
  row: UserContentMetadataRow,
  ctx: MapperContext
): UserContentMetadata {
  return {
    id: row.id,
    kind: row.kind,
    content: row.content,
    createdAt: row.createdAt,
    isOwn: row.postedById === ctx.viewerProfileId,
    postedBy: mapProfileSummary(row.postedBy),
    location: extractLocation(row) ?? undefined,
    images: row.images.map((j, position) => toPublicImage(j.image, position)),
    tags: mapTagsTranslated(row.tags, ctx.locale),
  }
}

/**
 * Maps a hydrated row (UserContent + all kind-specific content rows
 * + profile summary loaded eagerly) to the discriminated OwnerUserContent
 * union, with the reason for an active admin block.
 */
export function mapOwnerUserContent(row: OwnerContentRow, ctx: MapperContext): OwnerUserContent {
  const item = mapOwnerByKind(row, ctx)
  const [moderation] = row.moderationFlags
  return moderation ? { ...item, moderation } : item
}

/** Dispatches by `row.kind` and delegates to the per-kind owner mapper. */
function mapOwnerByKind(row: OwnerContentRow, ctx: MapperContext): OwnerUserContent {
  switch (row.kind) {
    case 'post':
      return mapDbPostToOwner(row, ctx)
    case 'event':
      return mapDbEventToOwner(row, ctx)
    case 'community':
      return mapDbCommunityToOwner(row, ctx)
  }
}

/** Public counterpart of `mapOwnerUserContent`, for non-owner list reads. */
export function mapPublicUserContent(
  row: HydratedContentRow,
  ctx: MapperContext
): PublicUserContent {
  switch (row.kind) {
    case 'post':
      return mapDbPostToPublic(row, ctx)
    case 'event':
      return mapDbEventToPublic(row, ctx)
    case 'community':
      return mapDbCommunityToPublic(row, ctx)
  }
}
