import { LRUCache } from 'lru-cache'

export function createTtlCache<T extends NonNullable<unknown>>(
  load: () => Promise<T>,
  ttlMs: number,
) {
  const cache = new LRUCache<string, T>({
    max: 1,
    ttl: ttlMs,
    ttlResolution: 0,
    fetchMethod: () => load(),
  })

  return () => cache.forceFetch('value')
}
