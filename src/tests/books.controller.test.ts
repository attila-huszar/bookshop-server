import { afterEach, beforeEach, describe, expect, it } from 'bun:test'
import { Hono } from 'hono'
import { errorHandler } from '@/errors/errorHandler'
import { mockBooksDB, mockValidate } from './test-setup'

const { books } = await import('@/controller/books.controller')
const app = new Hono()
  .onError((error, c) => errorHandler(c, error))
  .route('/api', books)
const book = {
  id: 7,
  title: 'Recommended book',
  author: 'An Author',
  authorId: 1,
  _id: 'internal-mongo-id',
  genre: 'Fiction',
  imgUrl: 'book.jpg',
  description: 'A book',
  publishYear: 2020,
  rating: 4,
  price: 10,
  discount: 10,
  discountPrice: 999,
  topSellers: false,
  featured: false,
}

beforeEach(() => {
  mockValidate
    .mockReset()
    .mockImplementation(
      (schema: { parse: (value: unknown) => unknown }, value: unknown) =>
        schema.parse(value),
    )
  mockBooksDB.getBooks
    .mockReset()
    .mockResolvedValue({ booksRecords: [book], booksCount: 12 })
  mockBooksDB.sampleBooks.mockReset().mockResolvedValue([book])
})

afterEach(() => {
  mockValidate.mockReset()
})

describe('books collection recommendations', () => {
  it('samples recommendations using the requested filters and returns public books', async () => {
    const response = await app.request(
      '/api/books?recommended=true&genre=Fiction&rating=gte%3A4',
    )
    const results = (await response.json()) as unknown[]

    expect(response.status).toBe(200)
    expect(mockBooksDB.sampleBooks.mock.calls).toEqual([
      [4, { recommended: true, genre: ['Fiction'], rating: { gte: 4 } }],
    ])
    expect(mockBooksDB.getBooks).not.toHaveBeenCalled()
    expect(response.headers.get('x-total-count')).toBe('1')
    expect(results).toMatchObject([
      { id: 7, author: 'An Author', discountPrice: 9 },
    ])
    expect(results[0]).not.toHaveProperty('authorId')
    expect(results[0]).not.toHaveProperty('_id')
  })

  it('uses ordinary catalogue filtering when recommended is false', async () => {
    const response = await app.request(
      '/api/books?recommended=false&topSellers=true',
    )

    expect(response.status).toBe(200)
    expect(mockBooksDB.getBooks).toHaveBeenCalledWith({
      recommended: false,
      topSellers: true,
    })
    expect(mockBooksDB.sampleBooks).not.toHaveBeenCalled()
    expect(response.headers.get('x-total-count')).toBe('12')
  })

  it('passes repeated price comparisons and an exclusive rating bound to the catalogue repository', async () => {
    const response = await app.request(
      '/api/books?discountPrice=gte%3A0&discountPrice=lt%3A15&rating=gt%3A4.5',
    )

    expect(response.status).toBe(200)
    expect(mockBooksDB.getBooks).toHaveBeenCalledWith({
      discountPrice: { gte: 0, lt: 15 },
      rating: { gt: 4.5 },
    })
  })

  it('rejects invalid recommendation flags before querying the database', async () => {
    const response = await app.request('/api/books?recommended=anything')

    expect(response.status).toBe(400)
    expect(mockBooksDB.sampleBooks).not.toHaveBeenCalled()
    expect(mockBooksDB.getBooks).not.toHaveBeenCalled()
  })

  it('returns an empty selection when the catalogue has no recommendations', async () => {
    mockBooksDB.sampleBooks.mockResolvedValue([])
    const response = await app.request('/api/books?recommended=true')

    expect(response.status).toBe(200)
    expect(response.headers.get('x-total-count')).toBe('0')
    expect(await response.json()).toEqual([])
  })

  it('propagates recommendation failures to the HTTP error handler', async () => {
    mockBooksDB.sampleBooks.mockRejectedValue(new Error('Database unavailable'))
    const response = await app.request('/api/books?recommended=true')

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ code: 'INTERNAL_ERROR' })
  })
})

describe('featured books', () => {
  it('returns a sample of three featured books', async () => {
    const featuredBook = { ...book, featured: true }
    mockBooksDB.sampleBooks.mockResolvedValue([
      { ...featuredBook, id: 11 },
      featuredBook,
      { ...featuredBook, id: 9 },
    ])

    const response = await app.request('/api/books?featured=true&authorId=1')
    const results = (await response.json()) as {
      id: number
      featured: boolean
    }[]

    expect(response.status).toBe(200)
    expect(mockBooksDB.sampleBooks.mock.calls).toEqual([
      [3, { featured: true, authorId: 1 }],
    ])
    expect(mockBooksDB.getBooks).not.toHaveBeenCalled()
    expect(response.headers.get('x-total-count')).toBe('3')
    expect(results).toHaveLength(3)
    expect(results.every(({ featured }) => featured)).toBe(true)
    expect(new Set(results.map(({ id }) => id))).toEqual(new Set([7, 9, 11]))
  })

  it('keeps queries for non-featured books paginated', async () => {
    const response = await app.request('/api/books?featured=false&page=2')

    expect(response.status).toBe(200)
    expect(mockBooksDB.getBooks.mock.calls).toEqual([
      [{ featured: false, page: 2 }],
    ])
    expect(mockBooksDB.sampleBooks).not.toHaveBeenCalled()
    expect(response.headers.get('x-total-count')).toBe('12')
  })
})
