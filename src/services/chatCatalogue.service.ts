import { getBooks } from '@/services/books.service'
import { authorsDB, booksDB } from '@/repositories'
import type { ChatDecision } from '@/validation/chatSchemas'
import {
  findCatalogueMatches,
  rankCatalogueBooks,
} from '@/utils/catalogue.utils'
import { createTtlCache } from '@/utils/ttlCache.utils'
import { bookSortOrders } from '@/constants/catalogue'
import { PAGINATION } from '@/constants/pagination'
import { TimeMs } from '@/constants/time'
import type { AuthorReference, Book, BookQuery, BookWithAuthor } from '@/types'
import { BookSort, ChatAction } from '@/types/enums'

type SearchDecision = Extract<ChatDecision, { action: ChatAction.Search }>
type CompareDecision = Extract<ChatDecision, { action: ChatAction.Compare }>
type CatalogueBook = Pick<
  BookWithAuthor,
  'id' | 'title' | 'author' | 'imgUrl' | 'rating' | 'discountPrice'
>

export type CatalogueReply =
  | { kind: ChatAction.Clarify }
  | {
      kind: 'results'
      total: number
      books: CatalogueBook[]
      alternatives?: CatalogueBook[]
    }
  | {
      kind: 'comparison'
      metric: CompareDecision['metric']
      books: CatalogueBook[]
    }

const emptyResults = {
  kind: 'results',
  total: 0,
  books: [],
} satisfies CatalogueReply
const chatBookLimit = 5
const alternativeLimit = 3
const cataloguePageBatchSize = 4
const catalogueLookupTtlMs = TimeMs.OneMinute

export const getChatCatalogueContext = createTtlCache(async (signal) => {
  signal.throwIfAborted()
  const [genres, authors] = await Promise.all([
    booksDB.getBookGenres(),
    authorsDB.getAuthorReferences(),
  ])
  signal.throwIfAborted()

  return { genres, authors }
}, catalogueLookupTtlMs)

const getChatBookReferences = createTtlCache(async (signal) => {
  signal.throwIfAborted()
  const references = await booksDB.getBookReferences()
  signal.throwIfAborted()

  return references
}, catalogueLookupTtlMs)

export async function searchChatCatalogue(
  decision: SearchDecision,
  authors: AuthorReference[],
  signal?: AbortSignal,
): Promise<CatalogueReply> {
  signal?.throwIfAborted()
  const { action, author, title, similarTo, themes, ...filters } = decision
  const query: BookQuery = { ...filters, limit: chatBookLimit }

  if (author) {
    const { matches } = findCatalogueMatches(
      author,
      authors,
      (candidate) => candidate.name,
    )
    if (!matches.length) {
      return emptyResults
    }

    if (matches.length > 1) {
      return { kind: ChatAction.Clarify }
    }

    query.authorId = matches[0]!.id
  }

  const references =
    title || similarTo ? await getChatBookReferences(signal) : []
  signal?.throwIfAborted()
  const findTitle = (name: string) =>
    findCatalogueMatches(name, references, (book) => book.title)
  if (title) {
    const { matches, fuzzy } = findTitle(title)
    if (!matches.length) {
      return emptyResults
    }

    if (fuzzy && matches.length > 1) {
      return { kind: ChatAction.Clarify }
    }

    query.bookIds = matches.map((book) => book.id)
  }

  let similarReferenceId: number | undefined

  if (similarTo) {
    const { matches } = findTitle(similarTo)
    if (matches.length) {
      query.excludeBookIds = matches.map((book) => book.id)
      if (matches.length === 1) {
        similarReferenceId = matches[0]!.id
      }
    }

    if (!themes && !query.genre) {
      const reference = similarReferenceId
        ? await booksDB.getBookById(similarReferenceId)
        : undefined
      signal?.throwIfAborted()
      if (!reference) {
        return { kind: ChatAction.Clarify }
      }

      query.genre = [reference.genre]
    }
  }

  if (themes) {
    query.keywords = [...new Set(themes.map((term) => term.toLowerCase()))]
  }

  const { booksRecords, booksCount } = await findRankedBooks(query, signal)
  signal?.throwIfAborted()
  if (booksCount) {
    return {
      kind: 'results',
      total: booksCount,
      books: booksRecords.map(toCatalogueBook),
    }
  }

  const genreFallbackReferenceId = themes && !query.genre && similarReferenceId

  if (genreFallbackReferenceId) {
    const reference = await booksDB.getBookById(genreFallbackReferenceId)
    signal?.throwIfAborted()
    if (reference) {
      const fallback = await findRankedBooks(
        {
          ...query,
          keywords: undefined,
          genre: [reference.genre],
        },
        signal,
      )
      if (fallback.booksCount) {
        return {
          kind: 'results',
          total: fallback.booksCount,
          books: fallback.booksRecords.map(toCatalogueBook),
        }
      }
    }
  }

  const alternatives = await findPriceAlternatives(query, signal)
  signal?.throwIfAborted()

  return alternatives.length ? { ...emptyResults, alternatives } : emptyResults
}

export async function compareChatBooks(
  decision: CompareDecision,
  catalogueBookIds: number[] = [],
  signal?: AbortSignal,
): Promise<CatalogueReply> {
  signal?.throwIfAborted()
  const displayed = new Set(catalogueBookIds)
  const bookIds = [...new Set(decision.bookIds)]
  if (bookIds.some((id) => !displayed.has(id))) {
    return { kind: ChatAction.Clarify }
  }

  const { booksRecords } = await getBooks({ bookIds, limit: bookIds.length })
  signal?.throwIfAborted()
  if (!booksRecords.length) {
    return emptyResults
  }

  const books = booksRecords.map(toCatalogueBook).sort((left, right) => {
    const order = bookIds.indexOf(left.id) - bookIds.indexOf(right.id)
    switch (decision.metric) {
      case 'price':
        return left.discountPrice - right.discountPrice || order
      case 'rating':
        return right.rating - left.rating || order
      default:
        return order
    }
  })

  return { kind: 'comparison', metric: decision.metric, books }
}

async function findRankedBooks(query: BookQuery, signal?: AbortSignal) {
  signal?.throwIfAborted()
  if (!query.keywords) {
    const result = await getBooks(query)
    signal?.throwIfAborted()

    return result
  }

  // The database keyword filter is a coarse substring OR match, so fetch every
  // matching page and rank in memory. Rating order provides stable tie ordering;
  // an explicitly requested sort is applied after ranking below.
  const first = await getBooks({
    ...query,
    sort: BookSort.RatingDesc,
    limit: PAGINATION.MAX_LIMIT,
    page: 1,
  })
  signal?.throwIfAborted()
  const booksRecords = [...first.booksRecords]
  const pageCount = Math.min(
    PAGINATION.MAX_PAGE,
    Math.ceil(first.booksCount / PAGINATION.MAX_LIMIT),
  )
  let finished = false

  for (
    let firstPage = 2;
    firstPage <= pageCount && !finished;
    firstPage += cataloguePageBatchSize
  ) {
    const batch = await Promise.all(
      Array.from(
        {
          length: Math.min(cataloguePageBatchSize, pageCount - firstPage + 1),
        },
        (_, index) => {
          signal?.throwIfAborted()

          return getBooks({
            ...query,
            sort: BookSort.RatingDesc,
            limit: PAGINATION.MAX_LIMIT,
            page: firstPage + index,
          })
        },
      ),
    )
    signal?.throwIfAborted()

    for (const next of batch) {
      if (!next.booksRecords.length) {
        finished = true
        break
      }

      booksRecords.push(...next.booksRecords)

      if (booksRecords.length >= first.booksCount) {
        finished = true
        break
      }
    }
  }

  const ranked = rankCatalogueBooks(booksRecords, query.keywords)
  const sorted = query.sort ? sortCatalogueBooks(ranked, query.sort) : ranked

  return {
    booksRecords: sorted.slice(0, chatBookLimit),
    booksCount: sorted.length,
  }
}

function sortCatalogueBooks<
  T extends Pick<Book, 'id' | 'discountPrice' | 'rating'>,
>(books: readonly T[], sort: BookSort): T[] {
  return [...books].sort((left, right) => {
    for (const [field, direction] of bookSortOrders[sort]) {
      const difference = (left[field] - right[field]) * direction
      if (difference !== 0) {
        return difference
      }
    }

    return 0
  })
}

async function findPriceAlternatives(query: BookQuery, signal?: AbortSignal) {
  const { discountPrice, ...filters } = query
  signal?.throwIfAborted()
  if (!discountPrice) {
    return []
  }

  const minimum = discountPrice.eq ?? discountPrice.gt ?? discountPrice.gte
  const maximum = discountPrice.eq ?? discountPrice.lt ?? discountPrice.lte
  const [below, above] = await Promise.all([
    minimum === undefined
      ? undefined
      : getBooks({
          ...filters,
          discountPrice:
            discountPrice.gt === undefined ? { lt: minimum } : { lte: minimum },
          sort: BookSort.PriceDesc,
          limit: alternativeLimit,
        }),
    maximum === undefined
      ? undefined
      : getBooks({
          ...filters,
          discountPrice:
            discountPrice.lt === undefined ? { gt: maximum } : { gte: maximum },
          sort: BookSort.PriceAsc,
          limit: alternativeLimit,
        }),
  ])
  signal?.throwIfAborted()
  const distance = (price: number) =>
    Math.max((minimum ?? -Infinity) - price, price - (maximum ?? Infinity))

  return [...(below?.booksRecords ?? []), ...(above?.booksRecords ?? [])]
    .sort(
      (left, right) =>
        distance(left.discountPrice) - distance(right.discountPrice),
    )
    .slice(0, alternativeLimit)
    .map(toCatalogueBook)
}

function toCatalogueBook({
  id,
  title,
  author,
  imgUrl,
  rating,
  discountPrice,
}: CatalogueBook): CatalogueBook {
  return { id, title, author, imgUrl, rating, discountPrice }
}
