import { Hono } from 'hono'
import { rateLimiter } from 'hono-rate-limiter'
import { bodyLimit } from 'hono/body-limit'
import { streamSSE } from 'hono/streaming'
import { env } from '@/config/env'
import { streamChatReply } from '@/services/chat.service'
import { chatRequestSchema } from '@/validation/chatSchemas'
import { API } from '@/constants/paths'
import { TimeMs } from '@/constants/time'
import { getRequestFailure } from '@/errors/errorHandler'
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

    const request = chatRequestSchema.parse(await c.req.json())
    const disconnect = new AbortController()
    const signal = AbortSignal.any([c.req.raw.signal, disconnect.signal])
    const updates = streamChatReply(request, signal)
    const first = await updates.next()

    c.header('X-Accel-Buffering', 'no')

    const response = streamSSE(c, async (stream) => {
      stream.onAbort(() => disconnect.abort())

      try {
        let update = first
        while (!update.done) {
          signal.throwIfAborted()
          const { event, data } = update.value
          await stream.writeSSE({ event, data: JSON.stringify(data) })
          update = await updates.next()
        }
      } catch (error) {
        if (!signal.aborted) {
          const { body } = getRequestFailure(c, error)
          await stream.writeSSE({ event: 'error', data: JSON.stringify(body) })
        }
      } finally {
        await updates.return()
      }
    })
    c.header('Cache-Control', 'no-store, no-transform')

    return response
  },
)
