import { z } from 'zod'

/** Why and when an admin blocked an item, as shown to its author. */
export const ModerationNoticeSchema = z.object({
  reason: z.string(),
  flaggedAt: z.coerce.date(),
})
export type ModerationNotice = z.infer<typeof ModerationNoticeSchema>
