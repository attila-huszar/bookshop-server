import type { GoogleRpcStatus } from '@google/genai'
import { z } from 'zod'
import { validationLimits } from '@/constants/validation'
import { ChatAction } from '@/types/enums'
import { bookFiltersSchema } from './bookQuerySchema'

const assistantText = z.string().trim().min(1).max(1_000)

export const chatRequestSchema = z.strictObject({
  messages: z
    .array(
      z.discriminatedUnion('role', [
        z.strictObject({
          role: z.literal('user'),
          text: z.string().trim().min(1).max(500),
        }),
        z.strictObject({ role: z.literal('assistant'), text: assistantText }),
      ]),
    )
    .min(1)
    .max(11)
    .refine((messages) => messages.at(-1)?.role === 'user', {
      message: 'Conversation must end with a user message',
    }),
})

export type ChatMessage = z.infer<typeof chatRequestSchema>['messages'][number]

export const chatDecisionSchema = z.union([
  z.strictObject({
    action: z.literal(ChatAction.Search),
    author: z
      .string()
      .trim()
      .min(1)
      .max(validationLimits.author.nameMaxLength)
      .optional(),
    ...bookFiltersSchema.shape,
  }),
  z.strictObject({ action: z.literal(ChatAction.Answer), text: assistantText }),
  z.strictObject({
    action: z.enum([ChatAction.Clarify, ChatAction.Unsupported]),
  }),
])

export const chatDecisionJsonSchema = z.toJSONSchema(chatDecisionSchema, {
  target: 'draft-7',
})

export const geminiQuotaErrorSchema = z.object({
  error: z.object({
    details: z
      .array(
        z.object({
          violations: z
            .array(
              z.object({
                quotaId: z.string(),
                quotaValue: z.string().optional(),
              }),
            )
            .optional(),
        }),
      )
      .optional(),
  }),
}) satisfies z.ZodType<{ error: Pick<GoogleRpcStatus, 'details'> }>
