import { z } from 'zod';

export const ReactionKindSchema = z.enum(['SMILE','PASS','NONE']);

export type ReactionKindType = `${z.infer<typeof ReactionKindSchema>}`

export default ReactionKindSchema;
