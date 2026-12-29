import type { MiddlewareHandler } from 'hono'
import { timeout } from 'hono/timeout'
import { httpPolicy } from '@/constants/http'
import { API } from '@/constants/paths'

const defaultTimeout = timeout(httpPolicy.requestTimeoutMs)
const chatTimeout = timeout(httpPolicy.chatRequestTimeoutMs)
const chatPath = `${API.api}${API.chat}`

export const requestTimeout: MiddlewareHandler = (c, next) => {
  if (c.req.method === 'POST' && c.req.path === chatPath) {
    return chatTimeout(c, next)
  }

  return defaultTimeout(c, next)
}
