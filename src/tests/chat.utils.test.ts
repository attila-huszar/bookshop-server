import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test'
import { sign } from 'hono/jwt'
import { env } from '@/config/env'
import { readChatInteractionId, signChatContinuation } from '@/utils/chat.utils'
import { TimeMs } from '@/constants/time'

const originalCookieSecret = env.cookieSecret
const model = 'gemini-test'

beforeEach(() => {
  env.cookieSecret = 'chat-continuation-test-secret'
})

afterEach(() => {
  env.cookieSecret = originalCookieSecret
})

describe('chat continuation tokens', () => {
  it('round trips the interaction ID for the same model', async () => {
    const token = await signChatContinuation('interaction-123', model)

    expect(await readChatInteractionId(token, model)).toBe('interaction-123')
  })

  it('rejects a token for a different model', async () => {
    const token = await signChatContinuation('interaction-123', model)

    expect(
      await readChatInteractionId(token, 'another-gemini-model'),
    ).toBeUndefined()
  })

  it('does not accept a token signed with the cookie secret directly', async () => {
    const token = await sign(
      {
        iss: 'bookshop-chat',
        interactionId: 'legacy-interaction',
        model,
        exp: Math.floor(Date.now() / TimeMs.OneSecond) + 60,
      },
      env.cookieSecret!,
    )

    expect(await readChatInteractionId(token, model)).toBeUndefined()
  })

  it('rejects an expired token', async () => {
    const clock = spyOn(Date, 'now').mockReturnValue(0)

    try {
      const token = await signChatContinuation('interaction-123', model)
      clock.mockReturnValue(TimeMs.OneDay + TimeMs.OneSecond)

      expect(await readChatInteractionId(token, model)).toBeUndefined()
    } finally {
      clock.mockRestore()
    }
  })
})
