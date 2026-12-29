import { sql, type SQLWrapper } from 'drizzle-orm'

type SplitFullNameResult = {
  firstName: string | null
  lastName: string | null
}

export const splitFullName = (fullName: string): SplitFullNameResult => {
  const parts = fullName
    .trim()
    .split(/\s+/)
    .map((p) => p.trim())
    .filter(Boolean)

  if (parts.length === 0) {
    return { firstName: null, lastName: null }
  }

  const firstName = parts[0] ?? null
  const lastName = parts.length > 1 ? parts.slice(1).join(' ') : null

  return { firstName, lastName }
}

export const getOrderRef = (paymentId: string): string =>
  paymentId.slice(-6).toUpperCase()

export const shortHash = (value: string) => {
  return Bun.CryptoHasher.hash('sha256', value, 'hex').slice(0, 12)
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function unicodeCaseInsensitivePattern(value: string) {
  return Array.from(value, (character) => {
    if (character.charCodeAt(0) < 128) {
      return escapeRegex(character)
    }

    const variants = new Set([
      character,
      character.toLowerCase(),
      character.toUpperCase(),
    ])
    const alternatives = [...variants].map(escapeRegex)

    return alternatives.length === 1
      ? alternatives[0]!
      : `(?:${alternatives.join('|')})`
  }).join('')
}

export function unicodeContains(column: SQLWrapper, value: string) {
  const pattern = `%${value.toLowerCase().replace(/[\\%_]/g, '\\$&')}%`

  return sql`unicode_lower(${column}) LIKE ${pattern} ESCAPE ${'\\'}`
}
