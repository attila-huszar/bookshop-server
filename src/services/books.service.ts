import { booksDB } from '@/repositories'
import { idSchema, validate } from '@/validation'
import { publicBookResponse } from '@/utils/response.utils'
import type { BookQuery } from '@/types'

export async function getBooks(query?: BookQuery): Promise<{
  booksRecords: ReturnType<typeof publicBookResponse>[]
  booksCount: number
}> {
  const collectionLimit = query?.featured
    ? 3
    : query?.recommended
      ? 4
      : undefined
  if (collectionLimit && !query?.sort) {
    const books = await booksDB.sampleBooks(collectionLimit, query)

    return {
      booksRecords: books.map(publicBookResponse),
      booksCount: books.length,
    }
  }

  const books = await booksDB.getBooks(
    collectionLimit ? { ...query, limit: collectionLimit } : query,
  )

  return {
    booksRecords: books.booksRecords.map(publicBookResponse),
    booksCount: books.booksCount,
  }
}

export async function getBookById(
  id: number,
): Promise<ReturnType<typeof publicBookResponse> | null> {
  const validatedId = validate(idSchema, id)
  const book = await booksDB.getBookById(validatedId)

  return book ? publicBookResponse(book) : null
}

export async function searchBooks(search: string) {
  return (await booksDB.searchBooks(search, 10)).map(publicBookResponse)
}
