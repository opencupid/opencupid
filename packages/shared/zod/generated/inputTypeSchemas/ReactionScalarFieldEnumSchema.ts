import { z } from 'zod';

export const ReactionScalarFieldEnumSchema = z.enum(['id','fromId','toId','kind','isAnonymous','reactedAt','matchedAt','notifiedAt','emailedAt','seenAt','closedAt']);

export default ReactionScalarFieldEnumSchema;
