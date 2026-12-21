import { afterAll, describe, expect, it, mock, spyOn } from 'bun:test'
import { HTTPException } from 'hono/http-exception'
import { env } from '@/config/env'
import type { CatalogueReply } from '@/services/chatCatalogue.service'
import type { ChatCatalogueContext } from '@/libs/geminiChat'
import { ChatAction } from '@/types/enums'

const originalApiKey = env.geminiApiKey
const create = mock()
env.geminiApiKey = 'chat-deadline-test-key'

await mock.module('@google/genai', () => ({
  GoogleGenAI: class {
    interactions = { create }
  },
}))

const geminiChat = await import('@/libs/geminiChat')
const chatCatalogue = await import('@/services/chatCatalogue.service')
const actualStreamGeminiDecision = geminiChat.streamGeminiDecision
const request = { messages: [{ role: 'user' as const, text: 'Hello' }] }

afterAll(() => {
  env.geminiApiKey = originalApiKey
})

describe('chat deadline', () => {
  it('bounds a pending catalogue lookup with the shared signal', async () => {
    let catalogueSignal: AbortSignal | undefined
    const getCatalogue = (signal: AbortSignal) => {
      catalogueSignal = signal
      return new Promise<ChatCatalogueContext>(() => undefined)
    }
    const updates = actualStreamGeminiDecision(
      request,
      getCatalogue,
      new AbortController().signal,
      AbortSignal.timeout(20),
    )

    const error = await updates.next().then(
      () => undefined,
      (reason: unknown) => reason,
    )

    expect(error).toBeInstanceOf(HTTPException)
    expect((error as HTTPException).status).toBe(504)
    expect(catalogueSignal?.aborted).toBe(true)
    expect(create).not.toHaveBeenCalled()
  })

  it('bounds post-Gemini catalogue work with the same deadline', async () => {
    const streamSpy = spyOn(
      geminiChat,
      'streamGeminiDecision',
    ).mockImplementation(() =>
      (async function* () {
        await Promise.resolve()
        yield { event: 'text' as const, data: 'Working' }

        return {
          decision: { action: ChatAction.Search, similarTo: 'Dune' },
          interactionId: 'interaction',
          catalogue: { genres: [], authors: [] },
        }
      })(),
    )
    const searchSpy = spyOn(
      chatCatalogue,
      'searchChatCatalogue',
    ).mockImplementation(() => new Promise<CatalogueReply>(() => undefined))

    try {
      const { streamChatReply } = await import('@/services/chat.service')
      const deadline = AbortSignal.timeout(20)
      const updates = streamChatReply(
        request,
        new AbortController().signal,
        deadline,
      )

      expect((await updates.next()).value).toEqual({
        event: 'text',
        data: 'Working',
      })
      const error = await updates.next().then(
        () => undefined,
        (reason: unknown) => reason,
      )

      expect(error).toBeInstanceOf(HTTPException)
      expect((error as HTTPException).status).toBe(504)
      expect(streamSpy.mock.calls[0]?.[3]).toBe(deadline)
      expect(searchSpy).toHaveBeenCalledTimes(1)
    } finally {
      streamSpy.mockRestore()
      searchSpy.mockRestore()
    }
  })
})
