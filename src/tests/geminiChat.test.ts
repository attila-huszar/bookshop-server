import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test'
import type { GoogleGenAI } from '@google/genai'
import { env } from '@/config/env'
import { signChatContinuation } from '@/utils/chat.utils'
import { openInteraction } from '@/libs/geminiChat'

const originalCookieSecret = env.cookieSecret
const catalogue = {
  genres: ['Fiction'],
  authors: [{ id: 1, name: 'Author' }],
}
const request = { messages: [{ role: 'user' as const, text: 'Hello' }] }

beforeEach(() => {
  env.cookieSecret = 'gemini-chat-test-secret'
})

afterEach(() => {
  env.cookieSecret = originalCookieSecret
})

describe('Gemini interaction continuation', () => {
  it('starts a fresh interaction with full context when the previous interaction is missing', async () => {
    const create = mock<(...args: unknown[]) => Promise<unknown>>()
    const client = { interactions: { create } } as unknown as GoogleGenAI
    const events: unknown = []
    create
      .mockRejectedValueOnce(
        Object.assign(new Error('Missing interaction'), { status: 404 }),
      )
      .mockImplementationOnce(() => Promise.resolve(events))
    const continuation = await signChatContinuation(
      'previous-interaction',
      env.geminiModel,
    )

    const result = await openInteraction(
      client,
      { ...request, continuation },
      catalogue,
      new AbortController().signal,
    )

    expect(result as unknown).toBe(events)
    expect(create).toHaveBeenCalledTimes(2)
    const first = create.mock.calls[0]![0] as {
      input: string
      previous_interaction_id?: string
    }
    const second = create.mock.calls[1]![0] as {
      input: string
      previous_interaction_id?: string
    }
    expect(first.previous_interaction_id).toBe('previous-interaction')
    expect(JSON.parse(first.input)).toEqual({ messages: request.messages })
    expect(second.previous_interaction_id).toBeUndefined()
    expect(JSON.parse(second.input)).toEqual({
      genres: catalogue.genres,
      authorNames: ['Author'],
      messages: request.messages,
    })
  })
})
