import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  spyOn,
} from 'bun:test'
import { Hono } from 'hono'
import { env } from '@/config/env'
import * as chatService from '@/services/chat.service'
import { API } from '@/constants/paths'
import { errorHandler } from '@/errors/errorHandler'
import { ChatAction, HttpErrorCode } from '@/types/enums'

const { chat } = await import('@/controller/chat.controller')
const app = new Hono()
  .onError((error, c) => errorHandler(c, error))
  .route('/api', chat)
const streamChatReplySpy = spyOn(chatService, 'streamChatReply')
const originalApiKey = env.geminiApiKey
const validRequest = { messages: [{ role: 'user', text: 'Hello' }] }

function successfulUpdates() {
  return (async function* () {
    await Promise.resolve()
    yield {
      event: 'reply' as const,
      data: {
        kind: ChatAction.Answer,
        text: 'Hello',
        continuation: 'token',
      } as const,
    }
  })()
}

function failingUpdates() {
  return (async function* () {
    await Promise.resolve()
    yield { event: 'text' as const, data: 'Partial' }
    throw new Error('stream failed')
  })()
}

function postChat(
  body: unknown = validRequest,
  headers: Record<string, string> = {},
) {
  return app.request(`/api${API.chat}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

beforeEach(() => {
  env.geminiApiKey = 'test-gemini-key'
  streamChatReplySpy.mockReset().mockImplementation(successfulUpdates)
})

afterEach(() => {
  env.geminiApiKey = originalApiKey
  streamChatReplySpy.mockReset()
})

afterAll(() => {
  streamChatReplySpy.mockRestore()
})

describe('chat controller', () => {
  it('returns 404 when chat is disabled', async () => {
    env.geminiApiKey = undefined

    const response = await postChat()

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ code: HttpErrorCode.NotFound })
    expect(streamChatReplySpy).not.toHaveBeenCalled()
  })

  it('returns 413 when the request exceeds the chat body limit', async () => {
    env.geminiApiKey = undefined
    const response = await postChat({
      messages: [{ role: 'user', text: 'x'.repeat(24 * 1024) }],
    })

    expect(response.status).toBe(413)
    expect(await response.json()).toEqual({
      code: HttpErrorCode.PayloadTooLarge,
    })
    expect(streamChatReplySpy).not.toHaveBeenCalled()
  })

  it('returns 429 after the per-client chat budget is exhausted', async () => {
    const headers = { 'CF-Connecting-IP': crypto.randomUUID() }

    for (let index = 0; index < 10; index++) {
      const response = await postChat(validRequest, headers)
      await response.text()
      expect(response.status).toBe(200)
    }

    const response = await postChat(validRequest, headers)
    expect(response.status).toBe(429)
    expect(await response.json()).toEqual({ code: HttpErrorCode.RateLimited })
  })

  it('writes an SSE error event when the stream fails after the first update', async () => {
    streamChatReplySpy.mockImplementation(failingUpdates)

    const response = await postChat(validRequest, {
      'CF-Connecting-IP': crypto.randomUUID(),
    })
    const body = await response.text()

    expect(response.status).toBe(200)
    expect(body).toContain('event: text')
    expect(body).toContain('event: error')
    expect(body).toContain(HttpErrorCode.Internal)
  })
})
