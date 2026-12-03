import { bookComparisonFields, bookSortOrders } from '@/constants/catalogue'
import type { BookQuery } from '@/types'
import type { BookSort } from '@/types/enums'

export function bookQueryBuilder(
  query?: BookQuery,
): Record<string, unknown> | undefined {
  if (!query) {
    return
  }

  const filter: Record<string, unknown> = {}

  for (const field of bookComparisonFields) {
    let comparisons: Record<string, number> | undefined

    for (const [operator, value] of Object.entries(query[field] ?? {})) {
      if (value !== undefined) {
        comparisons ??= {}
        comparisons[`$${operator}`] = value
      }
    }

    if (comparisons) {
      filter[field] = comparisons
    }
  }

  const { featured, topSellers, genre, title } = query

  if (Array.isArray(genre) && genre.length > 0) {
    filter.genre = { $in: genre }
  }

  if (typeof featured === 'boolean') {
    filter.featured = featured
  }

  if (typeof topSellers === 'boolean') {
    filter.topSellers = topSellers
  }

  if (title) {
    filter.title = {
      $regex: title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      $options: 'i',
    }
  }

  return filter
}

export function bookSortBuilder(sort: BookSort) {
  return Object.fromEntries(bookSortOrders[sort])
}
