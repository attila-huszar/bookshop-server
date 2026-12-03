import { describe, expect, it } from 'bun:test'
import { findCatalogueMatches } from '@/utils/catalogue.utils'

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
