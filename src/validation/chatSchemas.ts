import type { GoogleRpcStatus } from '@google/genai'
import { z } from 'zod'
import { validationLimits } from '@/constants/validation'
import { ChatAction } from '@/types/enums'
import {
  bookFiltersSchema,
  bookKeywordsSchema,
  bookSortSchema,
} from './bookQuerySchema'

const assistantText = z.string().trim().min(1).max(1_000)

export const chatRequestSchema = z
  .strictObject({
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
    continuation: z
      .strictObject({
        token: z.string().min(1).max(2_048),
        newMessageCount: z.int().positive(),
      })
      .optional(),
    catalogueBookIds: z.array(z.int().positive()).max(55).optional(),
  })
  .refine(
    ({ messages, continuation }) =>
      !continuation || continuation.newMessageCount <= messages.length,
    { path: ['continuation', 'newMessageCount'] },
  )

export type ChatRequest = z.infer<typeof chatRequestSchema>
export type ChatMessage = ChatRequest['messages'][number]

// Gemini's JSON Schema supports enum for constraining each action value.
export const chatDecisionSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.enum([ChatAction.Search]),
    author: z
      .string()
      .trim()
      .min(1)
      .max(validationLimits.author.nameMaxLength)
      .optional(),
    sort: bookSortSchema.optional(),
    similarTo: bookFiltersSchema.shape.title,
    themes: bookKeywordsSchema.optional(),
    ...bookFiltersSchema.shape,
  }),
  z.strictObject({
    action: z.enum([ChatAction.Compare]),
    bookIds: z.array(z.int().positive()).min(1).max(5),
    metric: z.enum(['price', 'rating', 'both']),
  }),
  z.strictObject({ action: z.enum([ChatAction.Answer]), text: assistantText }),
  z.strictObject({
    action: z.enum([ChatAction.Clarify, ChatAction.Unsupported]),
  }),
])

export type ChatDecision = z.infer<typeof chatDecisionSchema>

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
