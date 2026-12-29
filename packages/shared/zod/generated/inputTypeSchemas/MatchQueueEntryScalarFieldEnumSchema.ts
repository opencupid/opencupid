import { z } from 'zod';

export const MatchQueueEntryScalarFieldEnumSchema = z.enum(['viewerId','candidateId','isEligible','addedAt','closedAt','reopenedAt','shownAt','emailedAt']);

export default MatchQueueEntryScalarFieldEnumSchema;
