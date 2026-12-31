import type { MiddlewareHandler } from 'hono'

/** Secure default for private and token-bearing endpoints. */
export const noStoreMiddleware: MiddlewareHandler = async (c, next) => {
  c.header('Cache-Control', 'no-store')
  await next()
}

/** Public cache policy for static or deliberately cacheable data. */
export const publicCacheMiddleware = (
  maxAgeSeconds: number,
): MiddlewareHandler => {
  return async (c, next) => {
    c.header('Cache-Control', `public, max-age=${maxAgeSeconds}`)
    await next()
  }
}
