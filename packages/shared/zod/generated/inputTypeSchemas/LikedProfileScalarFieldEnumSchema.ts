import { z } from 'zod';

export const LikedProfileScalarFieldEnumSchema = z.enum(['id','fromId','toId','createdAt','isNew','isAnonymous','hiddenByRecipientAt','emailedAt','seenAt']);

export default LikedProfileScalarFieldEnumSchema;
