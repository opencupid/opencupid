import { z } from 'zod';

/////////////////////////////////////////
// LIKED PROFILE SCHEMA
/////////////////////////////////////////

/**
 * Retired: moved to Reaction by data-migrations/20270101120000_reaction.sql.
 * Nothing reads or writes it; dropped in the release after.
 */
export const LikedProfileSchema = z.object({
  id: z.cuid(),
  fromId: z.string(),
  toId: z.string(),
  createdAt: z.coerce.date(),
  isNew: z.boolean(),
  isAnonymous: z.boolean(),
  hiddenByRecipientAt: z.coerce.date().nullable(),
  emailedAt: z.coerce.date().nullable(),
  seenAt: z.coerce.date().nullable(),
})

export type LikedProfile = z.infer<typeof LikedProfileSchema>

export default LikedProfileSchema;
