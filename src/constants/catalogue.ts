export const maxItemQuantity = 100

export const bookComparisonFields = [
  'discount',
  'discountPrice',
  'publishYear',
  'rating',
] as const

export const catalogueFilterDefaults = {
  maxPrice: 500,
  minYear: 1000,
} as const
