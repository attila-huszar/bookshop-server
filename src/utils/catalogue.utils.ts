import type { Book } from '@/types'

function normalizeCatalogueText(text: string) {
  return text
    .normalize('NFD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export function findCatalogueMatches<T>(
  search: string,
  entries: readonly T[],
  getName: (entry: T) => string,
) {
  const query = normalizeCatalogueText(search)
  if (!query) {
    return { matches: [], fuzzy: false }
  }

  const names = entries.map((entry) => ({
    entry,
    name: normalizeCatalogueText(getName(entry)),
  }))
  const exact = names.filter(({ name }) => name === query)
  const partial = exact.length
    ? exact
    : names.filter(({ name }) => name.includes(query))
  if (partial.length || query.length < 4) {
    return { matches: partial.map(({ entry }) => entry), fuzzy: false }
  }

  const wordCount = query.split(' ').length
  let bestDistance = Math.min(3, Math.floor(query.length / 4))
  let matches: T[] = []

  for (const { entry, name } of names) {
    const words = name.split(' ')
    let distance = editDistance(query, name, bestDistance)
    if (words.length > wordCount) {
      for (let index = 0; index + wordCount <= words.length; index++) {
        const phrase = words.slice(index, index + wordCount).join(' ')
        distance = Math.min(distance, editDistance(query, phrase, bestDistance))
      }
    }

    if (distance < bestDistance) {
      bestDistance = distance
      matches = []
    }

    if (distance === bestDistance) {
      matches.push(entry)
    }
  }

  return { matches, fuzzy: true }
}

export function rankCatalogueBooks<
  T extends Pick<Book, 'title' | 'genre' | 'description'>,
>(books: readonly T[], keywords: readonly string[]): T[] {
  const terms = keywords.map(normalizeCatalogueText).filter(Boolean)
  return books
    .map((book) => {
      const text = ` ${normalizeCatalogueText(
        `${book.title} ${book.genre} ${book.description}`,
      )} `
      const score = terms.filter((term) => text.includes(` ${term} `)).length

      return { book, score }
    })
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score)
    .map(({ book }) => book)
}

function editDistance(left: string, right: string, limit: number) {
  if (Math.abs(left.length - right.length) > limit) {
    return Infinity
  }

  let previousPrevious: number[] = []
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index)

  for (let i = 1; i <= left.length; i++) {
    const current = [i]
    for (let j = 1; j <= right.length; j++) {
      const cost = Number(left[i - 1] !== right[j - 1])
      let distance = Math.min(
        current[j - 1]! + 1,
        previous[j]! + 1,
        previous[j - 1]! + cost,
      )
      if (
        i > 1 &&
        j > 1 &&
        left[i - 1] === right[j - 2] &&
        left[i - 2] === right[j - 1]
      ) {
        distance = Math.min(distance, previousPrevious[j - 2]! + 1)
      }

      current.push(distance)
    }

    previousPrevious = previous
    previous = current
  }

  return previous[right.length]!
}
