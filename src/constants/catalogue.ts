import { BookSort } from '@/types/enums'

export const maxItemQuantity = 100

export const bookComparisonFields = [
  'discount',
  'discountPrice',
  'publishYear',
  'rating',
] as const

type BookSortColumn = 'discountPrice' | 'rating' | 'id'

export const bookSortOrders = {
  [BookSort.PriceAsc]: [
    ['discountPrice', 1],
    ['rating', -1],
    ['id', 1],
  ],
  [BookSort.PriceDesc]: [
    ['discountPrice', -1],
    ['rating', -1],
    ['id', 1],
  ],
  [BookSort.RatingAsc]: [
    ['rating', 1],
    ['discountPrice', 1],
    ['id', 1],
  ],
  [BookSort.RatingDesc]: [
    ['rating', -1],
    ['discountPrice', 1],
    ['id', 1],
  ],
} satisfies Record<BookSort, [BookSortColumn, 1 | -1][]>

export const catalogueFilterDefaults = {
  maxPrice: 500,
  minYear: 1000,
} as const
