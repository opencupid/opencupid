import { z } from 'zod'
import { PublicImageSchema } from '../image/image.dto'
import { ModerationNoticeSchema } from '../moderation/moderation.dto'
import { ContentKindSchema } from '../userContent/userContent.dto'

export const AdminContentStatusSchema = z.enum(['all', 'active', 'blocked'])
export type AdminContentStatus = z.infer<typeof AdminContentStatusSchema>

/** Where the previous page ended, as `<createdAt ISO>_<id>`. Opaque to the client. */
const AdminContentCursorSchema = z
  .string()
  .regex(/^[^_]+_[^_]+$/)
  .transform((value) => {
    const [createdAt, id] = value.split('_') as [string, string]
    return { createdAt, id }
  })
  .pipe(z.object({ createdAt: z.coerce.date<string>(), id: z.string() }))
export type AdminContentCursor = z.infer<typeof AdminContentCursorSchema>

export function encodeAdminContentCursor({ createdAt, id }: AdminContentCursor): string {
  return `${createdAt.toISOString()}_${id}`
}

/** Query of GET /admin/content. */
export const AdminContentQuerySchema = z.object({
  kind: ContentKindSchema.optional(),
  status: AdminContentStatusSchema.default('all'),
  cursor: AdminContentCursorSchema.optional(),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
})
export type AdminContentQuery = z.infer<typeof AdminContentQuerySchema>

export const MAX_BLOCK_REASON_LENGTH = 1000

/** Body of POST /admin/content/:id/block. The author sees the reason verbatim. */
export const BlockContentPayloadSchema = z.object({
  reason: z.string().trim().min(1).max(MAX_BLOCK_REASON_LENGTH),
})
export type BlockContentPayload = z.infer<typeof BlockContentPayloadSchema>

export const AdminContentItemSchema = z.object({
  id: z.string(),
  kind: ContentKindSchema,
  content: z.string(),
  createdAt: z.coerce.date(),
  isVisible: z.boolean(),
  postedBy: z.object({ id: z.string(), publicName: z.string() }),
  images: z.array(PublicImageSchema),
  event: z.object({ venue: z.string().nullable() }).nullable(),
  community: z
    .object({
      description: z.string().nullable(),
      contactUrl: z.string().nullable(),
      contactEmail: z.string().nullable(),
    })
    .nullable(),
  moderation: ModerationNoticeSchema.nullable(),
})
export type AdminContentItem = z.infer<typeof AdminContentItemSchema>
