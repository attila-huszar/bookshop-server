import { createHmac } from 'node:crypto'
import { sign, verify } from 'hono/jwt'
import { env } from '@/config/env'
import { TimeMs } from '@/constants/time'

const continuationIssuer = 'bookshop-chat'

function getContinuationSecret() {
  // Domain-separate chat tokens from cookies signed with the same root secret.
  return createHmac('sha256', env.cookieSecret!)
    .update(continuationIssuer)
    .digest('hex')
}

export function signChatContinuation(interactionId: string, model: string) {
  return sign(
    {
      iss: continuationIssuer,
      interactionId,
      model,
      exp: Math.floor((Date.now() + TimeMs.OneDay) / TimeMs.OneSecond),
    },
    getContinuationSecret(),
  )
}

export async function readChatInteractionId(token: string, model: string) {
  try {
    const payload = await verify(token, getContinuationSecret(), {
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
