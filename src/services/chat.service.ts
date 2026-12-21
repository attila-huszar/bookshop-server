import { env } from '@/config/env'
import {
  type CatalogueReply,
  compareChatBooks,
  getChatCatalogueContext,
  searchChatCatalogue,
} from '@/services/chatCatalogue.service'
import type { ChatDecision, ChatRequest } from '@/validation/chatSchemas'
import { signChatContinuation } from '@/utils/chat.utils'
import {
  type ChatCatalogueContext,
  type ChatTextUpdate,
  streamGeminiDecision,
} from '@/libs/geminiChat'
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
): AsyncGenerator<ChatUpdate, void> {
  const { decision, interactionId, catalogue } = yield* streamGeminiDecision(
    request,
    getChatCatalogueContext,
    signal,
  )
  signal.throwIfAborted()

  const reply = await resolveChatReply(
    decision,
    catalogue,
    request.catalogueBookIds,
  )
  const continuation = await signChatContinuation(
    interactionId,
    env.geminiModel,
  )
  signal.throwIfAborted()

  yield { event: 'reply', data: { ...reply, continuation } }
}

function resolveChatReply(
  decision: ChatDecision,
  catalogue: ChatCatalogueContext,
  catalogueBookIds: number[] | undefined,
): ChatReply | Promise<ChatReply> {
  switch (decision.action) {
    case ChatAction.Answer:
      return { kind: decision.action, text: decision.text }
    case ChatAction.Search:
      return searchChatCatalogue(decision, catalogue.authors)
    case ChatAction.Compare:
      return compareChatBooks(decision, catalogueBookIds)
    default:
      return { kind: decision.action }
  }
}
