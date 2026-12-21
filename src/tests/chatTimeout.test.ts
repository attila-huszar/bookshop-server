import { describe, expect, it, spyOn } from 'bun:test'
import { createApp } from '@/app'
import { env } from '@/config/env'
import { httpPolicy } from '@/constants/http'
import { API } from '@/constants/paths'

describe('chat request timeout', () => {
  it('uses 15 seconds for chat POST and the default timeout elsewhere', async () => {
    const originalApiKey = env.geminiApiKey
    const timeoutSpy = spyOn(globalThis, 'setTimeout')
    const delays = () => timeoutSpy.mock.calls.map((call) => call[1])

    try {
      env.geminiApiKey = undefined
      const app = createApp(() => true)
      const chatPath = `${API.api}${API.chat}`

      expect(httpPolicy.chatRequestTimeoutMs).toBe(15_000)

      await app.request(chatPath, { method: 'POST' })
      expect(delays()).toContain(httpPolicy.chatRequestTimeoutMs)
      expect(delays()).not.toContain(httpPolicy.requestTimeoutMs)

      timeoutSpy.mockClear()
      await app.request(chatPath)
      expect(delays()).toContain(httpPolicy.requestTimeoutMs)
      expect(delays()).not.toContain(httpPolicy.chatRequestTimeoutMs)
    } finally {
      env.geminiApiKey = originalApiKey
      timeoutSpy.mockRestore()
    }
  })
})
