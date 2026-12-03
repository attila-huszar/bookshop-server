import type { GoogleRpcStatus } from '@google/genai'
import { z } from 'zod'
import { validationLimits } from '@/constants/validation'
import { bookFiltersSchema } from './bookQuerySchema'

export const chatRequestSchema = z.object({
  questions: z.array(z.string().trim().min(1).max(500)).min(1).max(6),
})

export const chatSearchSchema = z.strictObject({
  action: z.enum(['search', 'clarify', 'unsupported']),
  author: z
    .string()
    .trim()
    .min(1)
    .max(validationLimits.author.nameMaxLength)
    .optional(),
  ...bookFiltersSchema.shape,
})

export const chatSearchJsonSchema = z.toJSONSchema(chatSearchSchema, {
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
