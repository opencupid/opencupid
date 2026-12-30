import { z } from 'zod';

export const ModerationFlagScalarFieldEnumSchema = z.enum(['id','userContentId','reason','flaggedAt','flaggedBy','clearedAt','clearedBy']);

export default ModerationFlagScalarFieldEnumSchema;
