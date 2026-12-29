import { describe, expect, it } from 'bun:test'
import {
  findCatalogueMatches,
  rankCatalogueBooks,
} from '@/utils/catalogue.utils'

const name = (value: string) => value

describe('chat catalogue matching', () => {
  it.each([
    ['Dostoevksy', 'Fyodor Dostoevsky'],
    ['Dicknes', 'Charles Dickens'],
    ['Garcia Marquz', 'Gabriel García Márquez'],
  ])('matches the author typo %s', (spelling, expected) => {
    const authors = [
      'Fyodor Dostoevsky',
      'Charles Dickens',
      'Gabriel García Márquez',
    ]
    expect(findCatalogueMatches(spelling, authors, name).matches).toEqual([
      expected,
    ])
  })

  it('handles accents and title typos', () => {
    expect(
      findCatalogueMatches('les miserabels', ['Les Misérables'], name).matches,
    ).toEqual(['Les Misérables'])
  })

  it('keeps equally close edits ambiguous and leaves unrelated queries unmatched', () => {
    const titles = ['Dune', 'Duke']
    expect(findCatalogueMatches('Dufe', titles, name)).toEqual({
      matches: titles,
      fuzzy: true,
    })
    expect(findCatalogueMatches('Harry Potter', titles, name).matches).toEqual(
      [],
    )
  })
})

describe('chat catalogue keyword ranking', () => {
  const book = (title: string, description: string, genre = 'Fiction') => ({
    title,
    genre,
    description,
  })

  it('ignores keyword substrings inside longer words', () => {
    const books = [book('Toward the Light', 'A journey')]
    expect(rankCatalogueBooks(books, ['war'])).toEqual([])
  })

  it('matches multi-word keywords as phrases', () => {
    const books = [
      book('World War II', 'History'),
      book('War and Peace', 'Novel'),
    ]
    expect(
      rankCatalogueBooks(books, ['world war']).map(({ title }) => title),
    ).toEqual(['World War II'])
  })

  it('drops unmatched books and orders by whole-keyword match count', () => {
    const books = [
      book('Dune Messiah', 'Desert heir'),
      book('Unrelated', 'Nothing relevant'),
      book('Dune', 'A desert planet'),
    ]
    expect(
      rankCatalogueBooks(books, ['desert', 'planet']).map(({ title }) => title),
    ).toEqual(['Dune', 'Dune Messiah'])
  })
})
