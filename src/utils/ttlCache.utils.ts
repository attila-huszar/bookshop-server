import { LRUCache } from 'lru-cache'

export function createTtlCache<T extends NonNullable<unknown>>(
  load: (signal: AbortSignal) => Promise<T>,
  ttlMs: number,
) {
  const cache = new LRUCache<string, T>({
    max: 1,
    ttl: ttlMs,
    ttlResolution: 0,
    fetchMethod: (_key, _staleValue, { signal }) => load(signal),
  })

  return (signal?: AbortSignal) => cache.forceFetch('value', { signal })
}
