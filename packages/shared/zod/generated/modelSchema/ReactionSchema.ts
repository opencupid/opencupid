import { z } from 'zod';
import { ReactionKindSchema } from '../inputTypeSchemas/ReactionKindSchema'

/////////////////////////////////////////
// REACTION SCHEMA
/////////////////////////////////////////

/**
 * What one profile last decided about another; one row per direction. `kind` and
 * `matchedAt` are written only by setReaction (reaction.service.ts). Rows are
 * kept when someone changes their mind, so nobody is emailed twice about a smile.
 */
export const ReactionSchema = z.object({
  kind: ReactionKindSchema,
  /**
   * Handed to the recipient, who must not learn who sent an anonymous smile. So a
   * smile sent again after it was taken back gets a new one.
   */
  id: z.cuid(),
  fromId: z.string(),
  toId: z.string(),
  isAnonymous: z.boolean(),
  /**
   * When `kind` last changed.
   */
  reactedAt: z.coerce.date(),
  /**
   * Set on both rows while both people smile at each other.
   */
  matchedAt: z.coerce.date().nullable(),
  /**
   * Last live notification about it, see smileNotification.service.ts.
   */
  notifiedAt: z.coerce.date().nullable(),
  /**
   * Set when a daily smile email included it.
   */
  emailedAt: z.coerce.date().nullable(),
  /**
   * Set when the inbox or the match pop-up showed it.
   */
  seenAt: z.coerce.date().nullable(),
  /**
   * Off the inbox list: dismissed, or the match has a conversation or has ended.
   */
  closedAt: z.coerce.date().nullable(),
})

export type Reaction = z.infer<typeof ReactionSchema>

export default ReactionSchema;
