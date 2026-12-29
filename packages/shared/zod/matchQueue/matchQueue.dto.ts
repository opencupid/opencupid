import { z } from 'zod'
import { PublicProfileSchema } from '../profile/profile.dto'

/** One card of the match queue. Carries nothing the viewer isn't meant to know. */
export const MatchQueueItemSchema = z.object({
  profile: PublicProfileSchema,
  /** The candidate sent the viewer a named smile. False for an anonymous one. */
  smiledAtMe: z.boolean(),
})
export type MatchQueueItem = z.infer<typeof MatchQueueItemSchema>
