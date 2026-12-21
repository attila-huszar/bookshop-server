import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  lt,
  lte,
  notInArray,
  or,
  type SQL,
} from 'drizzle-orm'
import { booksTable } from '@/models/sqlite'
import { unicodeContains } from '@/utils/string.utils'
import { bookComparisonFields, bookSortOrders } from '@/constants/catalogue'
import type { BookQuery } from '@/types'
import type { BookSort } from '@/types/enums'

const operators = [
  ['eq', eq],
  ['gt', gt],
  ['gte', gte],
  ['lt', lt],
  ['lte', lte],
] as const

export function bookQueryBuilder(query?: BookQuery) {
  if (!query) {
    return
  }

  const comparisons: SQL[] = []

  for (const field of bookComparisonFields) {
    const filter = query[field]

    for (const [operator, compare] of operators) {
      const value = filter?.[operator]
      if (value !== undefined) {
        comparisons.push(compare(booksTable[field], value))
      }
    }
  }

  const {
    featured,
    topSellers,
    authorId,
    genre,
    title,
    bookIds,
    excludeBookIds,
    keywords,
  } = query
  const keywordMatches = keywords?.flatMap((keyword) => [
    unicodeContains(booksTable.title, keyword),
    unicodeContains(booksTable.description, keyword),
    unicodeContains(booksTable.genre, keyword),
  ])

  return and(
    ...comparisons,
    featured === undefined ? undefined : eq(booksTable.featured, featured),
    topSellers === undefined
      ? undefined
      : eq(booksTable.topSellers, topSellers),
    authorId === undefined ? undefined : eq(booksTable.authorId, authorId),
    genre?.length ? inArray(booksTable.genre, genre) : undefined,
    title ? unicodeContains(booksTable.title, title) : undefined,
    bookIds ? inArray(booksTable.id, bookIds) : undefined,
    excludeBookIds ? notInArray(booksTable.id, excludeBookIds) : undefined,
    keywordMatches ? or(...keywordMatches) : undefined,
  )
}

export function bookSortBuilder(sort: BookSort) {
  return bookSortOrders[sort].map(([column, direction]) =>
    direction === 1 ? asc(booksTable[column]) : desc(booksTable[column]),
  )
}
