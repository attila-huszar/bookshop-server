import { TimeMs } from '@/constants/time'

export const httpPolicy = {
  rateLimitWindowMs: TimeMs.FifteenMinutes,
  rateLimit: 500,
  requestTimeoutMs: TimeMs.TenSeconds,
  chatRequestTimeoutMs: TimeMs.FifteenSeconds,
  termsCacheSeconds: (365 * TimeMs.OneDay) / TimeMs.OneSecond,
} as const
