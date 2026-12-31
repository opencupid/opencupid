import { z } from 'zod'
import { ProfileSummarySchema } from '@zod/profile/profile.dto'

/** One entry in the viewer's inbox: a smile they received, or the match it became. */
export const InboxItemSchema = z.object({
  // The smile's own id, which says nothing about an anonymous sender
  id: z.string().cuid(),
  kind: z.enum(['smile', 'match']),
  profile: ProfileSummarySchema.nullable(), // null only for an anonymous smile
  isSeen: z.boolean(),
})

export type InboxItem = z.infer<typeof InboxItemSchema>

/** Answer to a smile. The same profiles go to both people, cut to what the pair may see. */
export const LikeResultSchema = z.object({
  isMatch: z.boolean(),
  matchId: z.string().cuid().nullable(), // id of the match in the viewer's inbox, if any
  from: ProfileSummarySchema, // the viewer
  to: ProfileSummarySchema, // the person they smiled at
})

export type LikeResult = z.infer<typeof LikeResultSchema>
