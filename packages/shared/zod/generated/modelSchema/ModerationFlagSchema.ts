import { z } from 'zod';

/////////////////////////////////////////
// MODERATION FLAG SCHEMA
/////////////////////////////////////////

/**
 * Admin block on one piece of content; active while clearedAt is null.
 * Exactly one target column is set (CHECK constraint in the migration), and a
 * target has at most one active flag (partial unique index in the migration).
 * To moderate another model, add its nullable FK here and to both of those,
 * and an isModerated column on that model.
 */
export const ModerationFlagSchema = z.object({
  id: z.cuid(),
  userContentId: z.string().nullable(),
  /**
   * Shown to the author verbatim.
   */
  reason: z.string(),
  flaggedAt: z.coerce.date(),
  flaggedBy: z.string(),
  clearedAt: z.coerce.date().nullable(),
  clearedBy: z.string().nullable(),
})

export type ModerationFlag = z.infer<typeof ModerationFlagSchema>

export default ModerationFlagSchema;
