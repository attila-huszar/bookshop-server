import { beforeEach, describe, expect, it } from 'bun:test'
import type { BookQuery, BookWithAuthor } from '@/types'
import { ChatAction } from '@/types/enums'
import { mockBooksDB } from './test-setup'

const { compareChatBooks, searchChatCatalogue } =
  await import('@/services/chatCatalogue.service')

const timestamp = new Date(0)

function book(id: number, price: number): BookWithAuthor {
  return {
    id,
    title: `Book ${id}`,
    author: 'Author',
    genre: 'Fiction',
    imgUrl: 'book.jpg',
    description: 'A book',
    publishYear: 2020,
    rating: 4,
    price,
    discount: 0,
    discountPrice: price,
    topSellers: false,
    featured: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
}

beforeEach(() => {
  mockBooksDB.getBooks.mockReset()
  mockBooksDB.sampleBooks.mockReset()
})

describe('chat catalogue service', () => {
  it('asks for clarification when an author matches multiple references', async () => {
    const result = await searchChatCatalogue(
      { action: ChatAction.Search, author: 'Dostoevsky' },
      [
        { id: 1, name: 'Fyodor Dostoevsky' },
        { id: 2, name: 'Fyodor Dostoevsky' },
      ],
    )

    expect(result).toEqual({ kind: ChatAction.Clarify })
    expect(mockBooksDB.getBooks).not.toHaveBeenCalled()
  })

  it('returns price alternatives when the exact price range has no matches', async () => {
    mockBooksDB.getBooks.mockImplementation((query?: BookQuery) => {
      const bounds = query?.discountPrice
      if (bounds?.gt === 10 && bounds?.lt === 20) {
        return Promise.resolve({ booksRecords: [], booksCount: 0 })
      }

      if (bounds?.lte === 10) {
        return Promise.resolve({
          booksRecords: [book(1, 9)],
          booksCount: 1,
        })
      }

      if (bounds?.gte === 20) {
        return Promise.resolve({
          booksRecords: [book(2, 21)],
          booksCount: 1,
        })
      }

      return Promise.resolve({ booksRecords: [], booksCount: 0 })
    })

    const result = await searchChatCatalogue(
      {
        action: ChatAction.Search,
        discountPrice: { gt: 10, lt: 20 },
      },
      [],
    )

    expect(result).toMatchObject({ kind: 'results', total: 0, books: [] })
    expect(result).toMatchObject({
      alternatives: [{ id: 1 }, { id: 2 }],
    })
  })

  it('rejects comparisons that reference books not displayed to the user', async () => {
    const result = await compareChatBooks(
      { action: ChatAction.Compare, bookIds: [1, 2], metric: 'price' },
      [1],
    )

    expect(result).toEqual({ kind: ChatAction.Clarify })
    expect(mockBooksDB.getBooks).not.toHaveBeenCalled()
  })

  it('orders comparison cards by the requested metric', async () => {
    mockBooksDB.getBooks.mockResolvedValue({
      booksRecords: [book(1, 20), book(2, 10)],
      booksCount: 2,
    })

    const result = await compareChatBooks(
      { action: ChatAction.Compare, bookIds: [1, 2], metric: 'price' },
      [1, 2],
    )

    expect(result).toMatchObject({
      kind: 'comparison',
      metric: 'price',
      books: [{ id: 2 }, { id: 1 }],
    })
  })
})
