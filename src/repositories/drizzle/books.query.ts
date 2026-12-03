import { and, eq, gt, gte, inArray, like, lt, lte, type SQL } from 'drizzle-orm'
import { booksTable } from '@/models/sqlite'
import { bookComparisonFields } from '@/constants/catalogue'
import type { BookQuery } from '@/types'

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

  const { featured, topSellers, authorId, genre, title } = query

  return and(
    ...comparisons,
    featured === undefined ? undefined : eq(booksTable.featured, featured),
    topSellers === undefined
      ? undefined
      : eq(booksTable.topSellers, topSellers),
    authorId === undefined ? undefined : eq(booksTable.authorId, authorId),
    genre?.length ? inArray(booksTable.genre, genre) : undefined,
    title ? like(booksTable.title, `%${title}%`) : undefined,
  )
}
