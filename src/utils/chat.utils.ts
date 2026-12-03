import { sign, verify } from 'hono/jwt'
import { env } from '@/config/env'
import { TimeMs } from '@/constants/time'

const continuationIssuer = 'bookshop-chat'

export function signChatContinuation(interactionId: string, model: string) {
  return sign(
    {
      iss: continuationIssuer,
      interactionId,
      model,
      exp: Math.floor((Date.now() + TimeMs.OneDay) / TimeMs.OneSecond),
    },
    env.cookieSecret!,
  )
}

export async function readChatInteractionId(token: string, model: string) {
  try {
    const payload = await verify(token, env.cookieSecret!, {
      alg: 'HS256',
      iss: continuationIssuer,
    })

    if (payload.model === model && typeof payload.interactionId === 'string') {
      return payload.interactionId
    }
  } catch {
    // An expired or invalid token starts a new interaction from the local history.
  }
}
