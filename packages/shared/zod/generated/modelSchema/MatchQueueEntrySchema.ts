import { z } from 'zod';

/////////////////////////////////////////
// MATCH QUEUE ENTRY SCHEMA
/////////////////////////////////////////

/**
 * One row per viewer and candidate, written only by matchQueue.service.ts.
 * The candidate is offered while isEligible is true and closedAt is null.
 * Rows are switched off, never deleted, so nobody becomes "new" twice.
 */
export const MatchQueueEntrySchema = z.object({
  viewerId: z.string(),
  candidateId: z.string(),
  /**
   * The pair currently passes the eligibility rules; differs by direction
   * when one of the two is hidden from results.
   */
  isEligible: z.boolean(),
  addedAt: z.coerce.date(),
  /**
   * The viewer smiled or passed, or the pair has a conversation.
   */
  closedAt: z.coerce.date().nullable(),
  /**
   * When a smile brought the candidate back after a pass; set at most once.
   */
  reopenedAt: z.coerce.date().nullable(),
  shownAt: z.coerce.date().nullable(),
  emailedAt: z.coerce.date().nullable(),
})

export type MatchQueueEntry = z.infer<typeof MatchQueueEntrySchema>

export default MatchQueueEntrySchema;
