import { z } from 'zod'
import { ProfileSummarySchema } from '@zod/profile/profile.dto'

export const InteractionEdgeSchema = z.object({
  profile: ProfileSummarySchema,
  isMatch: z.boolean(),
  isNew: z.boolean().default(true),
  isAnonymous: z.boolean().default(true),
  createdAt: z.string().datetime(), // ISO format
})

export type InteractionEdge = z.infer<typeof InteractionEdgeSchema>

export const InteractionEdgePairSchema = z.object({
  to: InteractionEdgeSchema,
  from: InteractionEdgeSchema,
  isMatch: z.boolean(),
})

export type InteractionEdgePair = z.infer<typeof InteractionEdgePairSchema>

export const ReceivedLikeSchema = InteractionEdgeSchema.extend({
  // The like row's id: an opaque handle for hiding it, which says nothing
  // about the (possibly anonymous) sender.
  id: z.string().cuid(),
  profile: ProfileSummarySchema.nullable(),
  // Whether the recipient has opened the inbox since receiving the like.
  isSeen: z.boolean(),
})

export type ReceivedLike = z.infer<typeof ReceivedLikeSchema>

export const InteractionStatsSchema = z.object({
  sent: z.array(InteractionEdgeSchema),
  matches: z.array(InteractionEdgeSchema),
  newMatchesCount: z.number().default(0),
  receivedLikes: z.array(ReceivedLikeSchema),
})

export type InteractionStats = z.infer<typeof InteractionStatsSchema>

/** One entry in the viewer's inbox: a smile they received, or the match it became. */
export const InboxItemSchema = z.object({
  // The smile's own id, which says nothing about an anonymous sender
  id: z.string().cuid(),
  kind: z.enum(['smile', 'match']),
  profile: ProfileSummarySchema.nullable(), // null only for an anonymous smile
  isSeen: z.boolean(),
})

export type InboxItem = z.infer<typeof InboxItemSchema>
