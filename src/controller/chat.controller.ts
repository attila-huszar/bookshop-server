import { Hono } from 'hono'
import { rateLimiter } from 'hono-rate-limiter'
import { bodyLimit } from 'hono/body-limit'
import { env } from '@/config/env'
import { searchCatalogueFromChat } from '@/services/chat.service'
import { chatRequestSchema } from '@/validation/chatSchemas'
import { API } from '@/constants/paths'
import { TimeMs } from '@/constants/time'
import { HttpErrorCode } from '@/types/enums'

export const chat = new Hono()

chat.get(API.chat, (c) => c.json({ enabled: Boolean(env.geminiApiKey) }))

chat.post(
  API.chat,
  bodyLimit({
    maxSize: 24 * 1024,
    onError: (c) => c.json({ code: HttpErrorCode.PayloadTooLarge }, 413),
  }),
  rateLimiter({
    windowMs: TimeMs.OneMinute,
    limit: 12,
    keyGenerator: () => 'catalogue-chat',
    skip: () => !env.geminiApiKey,
    handler: (c) => c.json({ code: HttpErrorCode.RateLimited }, 429),
  }),
  async (c) => {
    if (!env.geminiApiKey) {
      return c.json({ code: HttpErrorCode.NotFound }, 404)
    }

    const { questions } = chatRequestSchema.parse(await c.req.json())
    const reply = await searchCatalogueFromChat(questions, c.req.raw.signal)

    return c.json(reply)
  },
)
