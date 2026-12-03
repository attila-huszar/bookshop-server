import { z } from 'zod'
import { PAGINATION } from '@/constants/pagination'
import { validationLimits } from '@/constants/validation'
import { BookCollection, BookSort, ValidationRule } from '@/types/enums'
import { idSchema } from './commonSchemas'

const comparisonOperator = z.enum(['eq', 'gt', 'gte', 'lt', 'lte'])
const invalidRange = {
  message: 'Provide one comparison or a valid lower and upper bound',
  params: { rule: ValidationRule.FilterRange },
}

function comparisons(valueSchema: z.ZodNumber) {
  const bound = valueSchema.optional()

  return z
    .strictObject({ eq: bound, gt: bound, gte: bound, lt: bound, lte: bound })
    .refine((bounds) => {
      const count = Object.values(bounds).filter(
        (value) => value !== undefined,
      ).length
      if (count === 1) {
        return true
      }

      const lower = bounds.gt ?? bounds.gte
      const upper = bounds.lt ?? bounds.lte

      return (
        count === 2 &&
        lower !== undefined &&
        upper !== undefined &&
        (lower < upper ||
          (lower === upper &&
            bounds.gte !== undefined &&
            bounds.lte !== undefined))
      )
    }, invalidRange)
    .optional()
}

export const bookFiltersSchema = z.strictObject({
  genre: z.array(z.string().trim().min(1)).optional(),
  title: z
    .string()
    .trim()
    .min(1)
    .max(validationLimits.book.titleMaxLength)
    .optional(),
  [BookCollection.Featured]: z.boolean().optional(),
  [BookCollection.TopSellers]: z.boolean().optional(),
  [BookCollection.Recommended]: z.boolean().optional(),
  discount: comparisons(
    z.number().min(0).max(validationLimits.discountMaxPercent),
  ),
  discountPrice: comparisons(z.number().nonnegative()),
  publishYear: comparisons(z.number().int().positive()),
  rating: comparisons(
    z
      .number()
      .min(validationLimits.book.ratingMin)
      .max(validationLimits.book.ratingMax),
  ),
})

const booleanQuery = z.union([
  z.boolean(),
  z.enum(['true', 'false']).transform((value) => value === 'true'),
])

const wireComparison = z.preprocess(
  (value) => (typeof value === 'string' ? value.split(':') : undefined),
  z.tuple([
    comparisonOperator,
    z
      .string()
      .regex(/^\d+(\.\d+)?$/)
      .transform(Number),
  ]),
)

const wireComparisons = z
  .union([
    wireComparison.transform((value) => [value]),
    z.array(wireComparison).min(1).max(2),
  ])
  .refine(
    (values) => values.length === 1 || values[0]?.[0] !== values[1]?.[0],
    invalidRange,
  )
  .transform(
    (values): Partial<Record<z.infer<typeof comparisonOperator>, number>> =>
      Object.fromEntries(values),
  )

export const bookSortSchema = z.enum([
  BookSort.PriceAsc,
  BookSort.PriceDesc,
  BookSort.RatingAsc,
  BookSort.RatingDesc,
])

export const bookKeywordsSchema = z
  .array(z.string().trim().min(3).max(40))
  .min(1)
  .max(6)

export const bookRepositoryQuerySchema = bookFiltersSchema.extend({
  id: idSchema.optional(),
  authorId: idSchema.optional(),
  page: idSchema.pipe(z.number().max(PAGINATION.MAX_PAGE)).optional(),
  limit: idSchema.pipe(z.number().max(PAGINATION.MAX_LIMIT)).optional(),
  sort: bookSortSchema.optional(),
  bookIds: z.array(idSchema).min(1).optional(),
  excludeBookIds: z.array(idSchema).min(1).optional(),
  keywords: bookKeywordsSchema.optional(),
})

export const bookQuerySchema = bookRepositoryQuerySchema
  .omit({ sort: true, bookIds: true, excludeBookIds: true, keywords: true })
  .extend({
    genre: z.preprocess(
      (value) => (typeof value === 'string' ? [value] : value),
      bookFiltersSchema.shape.genre,
    ),
    [BookCollection.Featured]: booleanQuery.optional(),
    [BookCollection.TopSellers]: booleanQuery.optional(),
    [BookCollection.Recommended]: booleanQuery.optional(),
    discount: wireComparisons
      .pipe(bookFiltersSchema.shape.discount.unwrap())
      .optional(),
    discountPrice: wireComparisons
      .pipe(bookFiltersSchema.shape.discountPrice.unwrap())
      .optional(),
    publishYear: wireComparisons
      .pipe(bookFiltersSchema.shape.publishYear.unwrap())
      .optional(),
    rating: wireComparisons
      .pipe(bookFiltersSchema.shape.rating.unwrap())
      .optional(),
  })

export const bookSearchSchema = z.object({
  q: z
    .string()
    .trim()
    .min(validationLimits.search.minLength)
    .max(validationLimits.search.maxLength),
})
