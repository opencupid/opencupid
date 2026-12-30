import { z } from 'zod'
import { ProfileSummarySchema } from '../profile/profile.dto'
import { ConversationContextSchema } from '../interaction/interactionContext.dto'
import { LocationSchema } from '@zod/dto/location.dto'
import { PublicImageSchema } from '../image/image.dto'
import { MAX_TAGS_PER_CONTENT, PublicTagSchema } from '../tag/tag.dto'
import { ModerationNoticeSchema } from '../moderation/moderation.dto'
import { csvEnumSchema } from '../dto/csvEnum.dto'

/**
 * The kinds a `UserContent` row can hold. A subset of the map's
 * `USER_CONTENT_KINDS`, which additionally covers profiles — those live in
 * their own table and never appear as user content.
 */
export const CONTENT_KINDS = ['post', 'event', 'community'] as const
export const ContentKindSchema = z.enum(CONTENT_KINDS)
export type ContentKind = z.infer<typeof ContentKindSchema>

/**
 * Metadata shape used by feed/bounds/nearby/search and supercluster.
 * Row-level attributes only — no kind-specific content payload; consumers
 * branch on `kind` to fetch the per-kind content when they need it.
 */
export const UserContentMetadataSchema = z.object({
  id: z.string(),
  kind: ContentKindSchema,
  content: z.string(),
  postedBy: ProfileSummarySchema,
  location: LocationSchema.nullable().optional(),
  createdAt: z.coerce.date(),
  isOwn: z.boolean().default(false),
  images: z.array(PublicImageSchema).default([]),
  tags: z.array(PublicTagSchema).default([]),
})
export type UserContentMetadata = z.infer<typeof UserContentMetadataSchema>

/**
 * Pagination shape shared by every list-style content route. `.default()` on
 * each field guarantees parsed values are always populated, so service-side
 * `?? 20` / `?? 0` fallbacks are unnecessary.
 */
export const PaginationShape = {
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
} as const
export const PaginationSchema = z.object(PaginationShape)
export type Pagination = z.infer<typeof PaginationSchema>

export const UserContentQueryShape = {
  ...PaginationShape,
  kind: ContentKindSchema.optional(),
} as const

export const UserContentQuerySchema = z.object(UserContentQueryShape)
export type UserContentQuery = z.infer<typeof UserContentQuerySchema>

/**
 * Parses a comma-separated `kinds` query param into a deduped array of
 * `ContentKind` values — the kinds `UserContent` rows can actually hold.
 */
export const ContentKindsSchema = csvEnumSchema(CONTENT_KINDS)

export const NearbyContentQueryShape = {
  ...UserContentQueryShape,
  lat: z.coerce.number(),
  lon: z.coerce.number(),
  radius: z.coerce.number().int().min(1).max(500).default(50),
} as const

export const NearbyContentQuerySchema = z.object(NearbyContentQueryShape)
export type NearbyContentQuery = z.infer<typeof NearbyContentQuerySchema>

export const ContentParamsSchema = z.object({ id: z.string().cuid() })
export type ContentParams = z.infer<typeof ContentParamsSchema>

/**
 * Shared write-side fields for create payloads across all content kinds.
 * Per-kind schemas `.extend()` this with discriminator-bound fields
 * (e.g. `type` for posts, `startsAt` for events).
 *
 * `tagIds` lives here rather than on each kind so every present and future
 * content kind is taggable by construction. It survives into the Update
 * schemas (which derive from their Create counterpart), where an omitted
 * value leaves tags untouched and `[]` clears them — unlike `imageIds`,
 * which each kind omits from its Update schema because gallery edits go
 * through the image routes.
 */
export const BaseUserContentPayloadSchema = z.object({
  content: z.string().min(1).max(2000),
  country: z.string().nullable().optional(),
  cityName: z.string().nullable().optional(),
  lat: z.number().nullable().optional(),
  lon: z.number().nullable().optional(),
  tagIds: z.array(z.string().cuid()).max(MAX_TAGS_PER_CONTENT).optional(),
})
export type BaseUserContentPayload = z.infer<typeof BaseUserContentPayloadSchema>

/**
 * Owner-only fields layered onto per-kind public schemas to produce owner schemas.
 * Per-kind owner schemas: `PublicXxxSchema.merge(OwnerUserContentOverlaySchema)`.
 */
export const OwnerUserContentOverlaySchema = z.object({
  isDeleted: z.boolean(),
  isVisible: z.boolean(),
  /** Blocked by an admin; the author can't change or delete it. */
  isModerated: z.boolean(),
  /** Only GET /content/me loads it, and only blocked items have it. */
  moderation: ModerationNoticeSchema.optional(),
  isOwn: z.literal(true),
  updatedAt: z.coerce.date(),
})

/**
 * Detail-with-context shape: postedBy carries conversation context for non-owner viewers.
 * Per-kind schemas extend this base and add their own kind-specific content fields.
 */
export const PublicUserContentDetailBaseSchema = UserContentMetadataSchema.extend({
  postedBy: ProfileSummarySchema.merge(ConversationContextSchema),
})

/**
 * Discriminated-union schemas that combine post and event kinds.
 * Imported from @zod/userContent/publicContent.dto to avoid circular imports
 * (post.dto and event.dto import from this file; they cannot be imported here).
 */
export type {
  PublicUserContent,
  PublicUserContentDetail,
  OwnerUserContent,
} from './publicContent.dto'
