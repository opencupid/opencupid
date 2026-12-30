import {
  OwnerPostSchema,
  type PublicPost,
  type PublicPostDetail,
  type OwnerPost,
  type PostSummary,
} from '@zod/post/post.dto'
import type { EventSummary } from '@zod/event/event.dto'
import type { CommunitySummary } from '@zod/community/community.dto'
import type { PostWithMetadata, PostWithMetadataAndContext } from '@/services/post.service'
import type { DbProfileSummary } from '@zod/profile/profile.db'
import type { PostType } from '@prisma/client'
import { mapProfileSummary } from './profile.mappers'
import { mapConversationContext } from './interaction.mappers'
import { DbLocationToLocationDTO, extractLocation } from './location.mappers'
import { toOwnerImage, toPublicImage } from './image.mappers'
import { mapTagsTranslated } from './tag.mappers'
import type { MapperContext } from './context'

export function mapDbPostToPublic(row: PostWithMetadata, ctx: MapperContext): PublicPost {
  return {
    id: row.id,
    kind: 'post',
    type: row.post!.type,
    content: row.content,
    createdAt: row.createdAt,
    isOwn: row.postedById === ctx.viewerProfileId,
    postedBy: mapProfileSummary(row.postedBy),
    location: extractLocation(row) ?? undefined,
    images: row.images.map((j, position) => toPublicImage(j.image, position)),
    tags: mapTagsTranslated(row.tags, ctx.locale),
  }
}

export function mapDbPostToDetail(
  row: PostWithMetadataAndContext,
  ctx: MapperContext
): PublicPostDetail {
  return {
    id: row.id,
    kind: 'post',
    type: row.post!.type,
    content: row.content,
    createdAt: row.createdAt,
    isOwn: false,
    postedBy: {
      ...mapProfileSummary(row.postedBy),
      ...mapConversationContext(row.postedBy, ctx.viewerProfileId),
    },
    location: extractLocation(row) ?? undefined,
    images: row.images.map((j, position) => toPublicImage(j.image, position)),
    tags: mapTagsTranslated(row.tags, ctx.locale),
  }
}

export function mapDbPostToOwner(row: PostWithMetadata, ctx: MapperContext): OwnerPost {
  return OwnerPostSchema.parse({
    id: row.id,
    kind: 'post',
    type: row.post!.type,
    content: row.content,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    isDeleted: row.isDeleted,
    isVisible: row.isVisible,
    isModerated: row.isModerated,
    isOwn: true,
    postedBy: mapProfileSummary(row.postedBy),
    location: extractLocation(row) ?? undefined,
    images: row.images.map((j, position) => toOwnerImage(j.image, position)),
    tags: mapTagsTranslated(row.tags, ctx.locale),
  })
}

/** Input shape for `mapPostSummary` — what the search query hydrates. */
export type DbPostForSummary = {
  id: string
  kind: 'post'
  content: string
  country: string | null
  cityName: string | null
  lat: number | null
  lon: number | null
  postedBy: DbProfileSummary
  post: { type: PostType }
}

/** Lightweight post mapper used by /search omnibox results. */
export function mapPostSummary(row: DbPostForSummary): PostSummary {
  return {
    id: row.id,
    kind: 'post',
    type: row.post.type,
    content: row.content,
    location: DbLocationToLocationDTO(row),
    postedBy: mapProfileSummary(row.postedBy),
  }
}

/** Input shape for `mapEventSummary` — what the search query hydrates. */
export type DbEventForSummary = {
  id: string
  kind: 'event'
  content: string
  country: string | null
  cityName: string | null
  lat: number | null
  lon: number | null
  postedBy: DbProfileSummary
  event: { startsAt: Date }
}

/** Lightweight event mapper used by /search omnibox results. */
export function mapEventSummary(row: DbEventForSummary): EventSummary {
  return {
    id: row.id,
    kind: 'event',
    content: row.content,
    startsAt: row.event.startsAt,
    location: DbLocationToLocationDTO(row),
    postedBy: mapProfileSummary(row.postedBy),
  }
}

/** Input shape for `mapCommunitySummary` — what the search query hydrates. */
export type DbCommunityForSummary = {
  id: string
  kind: 'community'
  content: string
  country: string | null
  cityName: string | null
  lat: number | null
  lon: number | null
  postedBy: DbProfileSummary
  community: { yearFounded: number | null }
}

/** Lightweight community mapper used by /search omnibox results. */
export function mapCommunitySummary(row: DbCommunityForSummary): CommunitySummary {
  return {
    id: row.id,
    kind: 'community',
    content: row.content,
    yearFounded: row.community.yearFounded,
    location: DbLocationToLocationDTO(row),
    postedBy: mapProfileSummary(row.postedBy),
  }
}
