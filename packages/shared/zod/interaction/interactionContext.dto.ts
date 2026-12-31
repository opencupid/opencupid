import z from 'zod'

/**
 * How far the viewer and a target profile are:
 *   none        nobody has smiled, or they did so anonymously, which the viewer must not learn
 *   smiled      only the viewer has smiled
 *   smiledAtMe  they sent the viewer a named smile
 *   match       both have smiled
 */
export const DatingStageSchema = z.enum(['none', 'smiled', 'smiledAtMe', 'match'])
export type DatingStage = z.infer<typeof DatingStageSchema>

// Dating interaction state between the viewer and a target profile.
// See mapDatingContext() in interaction.mappers.ts for the mapping logic.
export const DatingContextSchema = z.object({
  stage: DatingStageSchema.nullable().default(null), // null: the pair isn't eligible for dating
  isAnonymous: z.boolean().default(true), // is MY like anonymous? (defaults true = safe)
})

export type DatingContext = z.infer<typeof DatingContextSchema>

export const ConversationContextSchema = z.object({
  haveConversation: z.boolean().default(false),
  canMessage: z.boolean().default(false),
  conversationId: z.string().nullable().default(null),
  initiated: z.boolean().default(false),
})
export type ConversationContext = z.infer<typeof ConversationContextSchema>

export const InteractionContextSchema = ConversationContextSchema.merge(DatingContextSchema)

export type InteractionContext = z.infer<typeof InteractionContextSchema>
