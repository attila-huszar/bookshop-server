import { env } from '@/config/env'
import { getAuthorsByName } from '@/services/authors.service'
import { getBooks } from '@/services/books.service'
import { booksDB } from '@/repositories'
import type { ChatDecision, ChatRequest } from '@/validation/chatSchemas'
import { signChatContinuation } from '@/utils/chat.utils'
import { type ChatTextUpdate, streamGeminiDecision } from '@/libs/geminiChat'
import type { BookQuery, BookWithAuthor } from '@/types'
import { ChatAction } from '@/types/enums'

type ChatReply =
  | { kind: ChatAction.Answer; text: string }
  | { kind: ChatAction.Clarify | ChatAction.Unsupported }
  | {
      kind: 'results'
      total: number
      books: Pick<
        BookWithAuthor,
        'id' | 'title' | 'author' | 'imgUrl' | 'rating' | 'discountPrice'
      >[]
    }
type ChatUpdate =
  | ChatTextUpdate
  | { event: 'reply'; data: ChatReply & { continuation: string } }

export async function* streamChatReply(
  request: ChatRequest,
  signal: AbortSignal,
): AsyncGenerator<ChatUpdate, void> {
  const { decision, interactionId } = yield* streamGeminiDecision(
    request,
    booksDB.getBookGenres,
    signal,
  )
  signal.throwIfAborted()

  const reply = await resolveChatReply(decision)
  const continuation = await signChatContinuation(
    interactionId,
    env.geminiModel,
  )
  signal.throwIfAborted()

  yield { event: 'reply', data: { ...reply, continuation } }
}

async function resolveChatReply(decision: ChatDecision): Promise<ChatReply> {
  if (decision.action === ChatAction.Answer) {
    return { kind: decision.action, text: decision.text }
  }

  if (decision.action !== ChatAction.Search) {
    return { kind: decision.action }
  }

  const { action, author, ...filters } = decision
  const query: BookQuery = { ...filters, limit: 5 }

  if (author) {
    const matches = await getAuthorsByName(author)
    if (matches.length === 0) {
      return { kind: 'results', total: 0, books: [] }
    }

    const name = author.toLowerCase()
    const [match, other] =
      matches.length === 1
        ? matches
        : matches.filter((match) => match.name.toLowerCase() === name)

    if (!match || other) {
      return { kind: ChatAction.Clarify }
    }

    query.authorId = match.id
  }

  const { booksRecords, booksCount } = await getBooks(query)

  return {
    kind: 'results',
    total: booksCount,
    books: booksRecords.map(
      ({ id, title, author, imgUrl, rating, discountPrice }) => ({
        id,
        title,
        author,
        imgUrl,
        rating,
        discountPrice,
      }),
    ),
  }
}
