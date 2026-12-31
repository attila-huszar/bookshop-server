import { TimeMs } from '@/constants/time'

export const httpPolicy = {
  rateLimitWindowMs: TimeMs.FifteenMinutes,
  rateLimit: 500,
  requestTimeoutMs: TimeMs.TenSeconds,
  chatRequestTimeoutMs: TimeMs.ThirtyFiveSeconds,
  termsCacheSeconds: (365 * TimeMs.OneDay) / TimeMs.OneSecond,
  catalogueCacheSeconds: TimeMs.FiveMinutes / TimeMs.OneSecond,
  staticCacheSeconds: TimeMs.OneDay / TimeMs.OneSecond,
} as const
