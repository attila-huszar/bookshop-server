import { AuthorModel, BookModel } from '@/models/mongo'
import type {
  BookDocPopulatedWithAuthorId,
  BookDocPopulatedWithAuthorName,
} from '@/models/mongo/BookModel'
import { unicodeCaseInsensitivePattern } from '@/utils/string.utils'
import { catalogueFilterDefaults } from '@/constants/catalogue'
import { PAGINATION } from '@/constants/pagination'
import type {
  Book,
  BookInsert,
  BookQuery,
  BookUpdate,
  BookWithAuthor,
} from '@/types'
import { bookQueryBuilder, bookSortBuilder } from './books.query'

type AggregateResult = {
  _id: null
  minPrice: number
  maxPrice: number
  minYear: number
  maxYear: number
}

async function getBookFilter(query?: BookQuery) {
  const filter = bookQueryBuilder(query) ?? {}
  if (query?.authorId === undefined) {
    return filter
  }

  const author = await AuthorModel.findOne({ id: query.authorId })
    .select({ _id: true })
    .lean()
    .exec()

  return author ? { ...filter, authorId: author._id } : null
}

export async function getBooks(query?: BookQuery): Promise<{
  booksRecords: BookWithAuthor[]
  booksCount: number
}> {
  const page = Math.min(Math.max(1, query?.page ?? 1), PAGINATION.MAX_PAGE)
  const limit = Math.min(
    Math.max(1, query?.limit ?? PAGINATION.DEFAULT_LIMIT),
    PAGINATION.MAX_LIMIT,
  )
  const offset = (page - 1) * limit

  const filter = await getBookFilter(query)
  if (!filter) {
    return { booksRecords: [], booksCount: 0 }
  }

  const booksCount = await BookModel.countDocuments(filter)
  const booksQuery = BookModel.find(filter)
  if (query?.sort) {
    booksQuery.sort(bookSortBuilder(query.sort))
  }

  const booksRecords = await booksQuery
    .populate('authorId', 'name')
    .skip(offset)
    .limit(limit)
    .lean<BookDocPopulatedWithAuthorName[]>()
    .exec()

  const booksWithAuthor: BookWithAuthor[] = booksRecords.map((book) => ({
    ...book,
    author: book.authorId?.name ?? null,
  }))

  return { booksRecords: booksWithAuthor, booksCount }
}

export async function getBookById(
  bookId: number,
): Promise<BookWithAuthor | null> {
  const book = await BookModel.findOne({ id: bookId })
    .populate('authorId', 'name')
    .lean<BookDocPopulatedWithAuthorName>()
    .exec()

  if (!book) {
    return null
  }

  const author = book?.authorId?.name ?? null

  return {
    ...book,
    author,
  }
}

export async function getBookReferences() {
  return BookModel.find({}, { _id: false, id: true, title: true })
    .lean<Pick<Book, 'id' | 'title'>[]>()
    .exec()
}

export async function getAllBooks(): Promise<Book[]> {
  const books = await BookModel.find()
    .populate('authorId', 'id')
    .lean<BookDocPopulatedWithAuthorId[]>()
    .exec()

  return books.map((book) => {
    const authorId = book.authorId?.id

    if (authorId == null) {
      throw new Error(`Book ${book.id} has no authorId`)
    }

    return {
      ...book,
      authorId,
    }
  })
}

export async function insertBook(book: BookInsert): Promise<Book> {
  let authorObjectId = null

  if (book.authorId) {
    const author = await AuthorModel.findOne({ id: book.authorId })
      .select('_id')
      .lean()
      .exec()

    if (!author) {
      throw new Error(`Author with id ${book.authorId} not found`)
    }

    authorObjectId = author._id
  }

  const bookWithAuthor = {
    ...book,
    authorId: authorObjectId,
  }

  const created = await BookModel.create(bookWithAuthor)
  const bookObj = created.toObject()

  return {
    ...bookObj,
    authorId: book.authorId,
  }
}

export async function updateBook(
  bookId: number,
  book: BookUpdate,
): Promise<Book | null> {
  const updateData: Record<string, unknown> = { ...book }

  if (book.authorId !== undefined) {
    if (book.authorId === null) {
      updateData.authorId = null
    } else {
      const author = await AuthorModel.findOne({ id: book.authorId })
        .select('_id')
        .lean()

      if (!author) {
        throw new Error(`Author with id ${book.authorId} not found`)
      }

      updateData.authorId = author._id
    }
  }

  const updated = await BookModel.findOneAndUpdate({ id: bookId }, updateData, {
    returnDocument: 'after',
  })
    .populate('authorId', 'id')
    .lean<BookDocPopulatedWithAuthorId>()
    .exec()

  if (!updated) {
    return null
  }

  const authorId = updated.authorId?.id

  if (authorId == null) {
    throw new Error(`Book ${bookId} has no authorId`)
  }

  return {
    ...updated,
    authorId,
  }
}

export async function hardDeleteBooks(
  bookIds: number[],
): Promise<Book['id'][]> {
  await BookModel.deleteMany({ id: { $in: bookIds } }).exec()

  return bookIds
}

export async function getBookGenres(): Promise<string[]> {
  const genres = await BookModel.distinct('genre')

  return genres.filter((genre): genre is string => genre != null)
}

export async function getBookSearchOptions(): Promise<{
  genre: string[]
  price: [number, number]
  publishYear: [number, number]
}> {
  const prices = await BookModel.aggregate<AggregateResult>([
    {
      $group: {
        _id: null,
        minPrice: { $min: '$discountPrice' },
        maxPrice: { $max: '$discountPrice' },
        minYear: { $min: '$publishYear' },
        maxYear: { $max: '$publishYear' },
      },
    },
  ])
  const genres = await getBookGenres()
  const minMax = prices[0]

  return {
    price: [
      minMax?.minPrice ?? 0,
      minMax?.maxPrice ?? catalogueFilterDefaults.maxPrice,
    ],
    publishYear: [
      minMax?.minYear ?? catalogueFilterDefaults.minYear,
      minMax?.maxYear ?? new Date().getFullYear(),
    ],
    genre: genres,
  }
}

export async function sampleBooks(
  limit: number,
  query?: BookQuery,
): Promise<BookWithAuthor[]> {
  const filter = await getBookFilter(query)
  if (!filter) {
    return []
  }

  const records = await BookModel.aggregate<BookDocPopulatedWithAuthorName>([
    ...(Object.keys(filter).length ? [{ $match: filter }] : []),
    { $sample: { size: limit } },
  ])

  await BookModel.populate(records, { path: 'authorId', select: 'name' })

  return records.map((book) => ({
    ...book,
    author: book.authorId?.name ?? null,
  }))
}

export async function getImageUrls(): Promise<string[]> {
  const records = await BookModel.find().select({ imgUrl: 1 }).lean().exec()

  return records.map((record) => record.imgUrl)
}

export async function searchBooks(
  search: string,
  limit: number,
): Promise<BookWithAuthor[]> {
  const pattern = unicodeCaseInsensitivePattern(search)
  const match = { $regex: pattern, $options: 'i' }

  return BookModel.aggregate<BookWithAuthor>([
    {
      $lookup: {
        from: AuthorModel.collection.name,
        localField: 'authorId',
        foreignField: '_id',
        as: 'searchAuthor',
      },
    },
    { $match: { $or: [{ title: match }, { 'searchAuthor.name': match }] } },
    {
      $set: {
        searchTitleMatch: {
          $regexMatch: { input: '$title', regex: pattern, options: 'i' },
        },
        author: {
          $ifNull: [{ $arrayElemAt: ['$searchAuthor.name', 0] }, null],
        },
      },
    },
    { $sort: { searchTitleMatch: -1, id: 1 } },
    { $limit: limit },
    {
      $project: {
        searchAuthor: 0,
        searchTitleMatch: 0,
        authorId: 0,
        _id: 0,
        __v: 0,
      },
    },
  ]).exec()
}
