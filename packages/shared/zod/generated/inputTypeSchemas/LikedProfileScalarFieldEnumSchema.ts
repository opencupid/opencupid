import { z } from 'zod';

export const LikedProfileScalarFieldEnumSchema = z.enum(['id','fromId','toId','createdAt','isNew','isAnonymous','hiddenByRecipientAt']);

export default LikedProfileScalarFieldEnumSchema;
