import { env } from '@/config/env'
import {
  type CatalogueReply,
  compareChatBooks,
  searchChatCatalogue,
} from '@/services/chatCatalogue.service'
import { authorsDB, booksDB } from '@/repositories'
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
    getCatalogueContext,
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

async function getCatalogueContext(): Promise<ChatCatalogueContext> {
  const [genres, authors] = await Promise.all([
    booksDB.getBookGenres(),
    authorsDB.getAuthorReferences(),
  ])

  return { genres, authors }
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
