import { HTTPException } from 'hono/http-exception'
import { env } from '@/config/env'
import {
  type CatalogueReply,
  compareChatBooks,
  getChatCatalogueContext,
  searchChatCatalogue,
} from '@/services/chatCatalogue.service'
import type { ChatDecision, ChatRequest } from '@/validation/chatSchemas'
import { signChatContinuation, withChatAbort } from '@/utils/chat.utils'
import {
  type ChatCatalogueContext,
  type ChatTextUpdate,
  streamGeminiDecision,
} from '@/libs/geminiChat'
import { httpPolicy } from '@/constants/http'
import { TimeMs } from '@/constants/time'
import { ChatAction } from '@/types/enums'

type ChatReply =
  | { kind: ChatAction.Answer; text: string }
  | { kind: ChatAction.Unsupported }
  | CatalogueReply
type ChatUpdate =
  | ChatTextUpdate
  | { event: 'reply'; data: ChatReply & { continuation: string } }

export async function* streamChatReply(
  request: ChatRequest,
  signal: AbortSignal,
  deadline: AbortSignal = AbortSignal.timeout(
    httpPolicy.chatRequestTimeoutMs - TimeMs.TwoSeconds,
  ),
): AsyncGenerator<ChatUpdate, void> {
  const chatSignal = AbortSignal.any([signal, deadline])

  try {
    const { decision, interactionId, catalogue } = yield* streamGeminiDecision(
      request,
      getChatCatalogueContext,
      signal,
      deadline,
    )
    chatSignal.throwIfAborted()

    const reply = await withChatAbort(
      resolveChatReply(
        decision,
        catalogue,
        request.catalogueBookIds,
        chatSignal,
      ),
      chatSignal,
    )
    const continuation = await withChatAbort(
      signChatContinuation(interactionId, env.geminiModel),
      chatSignal,
    )
    chatSignal.throwIfAborted()

    yield { event: 'reply', data: { ...reply, continuation } }
  } catch (error) {
    if (deadline.aborted) {
      throw new HTTPException(504, { message: 'Chat request timed out' })
    }

    if (signal.aborted) {
      throw new HTTPException(408)
    }

    throw error
  }
}

function resolveChatReply(
  decision: ChatDecision,
  catalogue: ChatCatalogueContext,
  catalogueBookIds: number[] | undefined,
  signal: AbortSignal,
): ChatReply | Promise<ChatReply> {
  switch (decision.action) {
    case ChatAction.Answer:
      return { kind: decision.action, text: decision.text }
    case ChatAction.Search:
      return searchChatCatalogue(decision, catalogue.authors, signal)
    case ChatAction.Compare:
      return compareChatBooks(decision, catalogueBookIds, signal)
    default:
      return { kind: decision.action }
  }
}
