import { ApiError, GoogleGenAI } from '@google/genai'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { env } from '@/config/env'
import { getAuthorsByName } from '@/services/authors.service'
import { getBooks } from '@/services/books.service'
import { getBookSearchOptions } from '@/services/bookSearchOptions.service'
import {
  chatSearchJsonSchema,
  chatSearchSchema,
  geminiQuotaErrorSchema,
} from '@/validation/chatSchemas'
import { log } from '@/libs/logger'
import { httpPolicy } from '@/constants/http'
import { TimeMs } from '@/constants/time'
import catalogueSearchPrompt from '@/resources/prompts/catalogueSearch.txt' with { type: 'text' }
import type { BookQuery } from '@/types'

const systemInstruction = catalogueSearchPrompt.trimEnd()

const ai = env.geminiApiKey
  ? new GoogleGenAI({
      apiKey: env.geminiApiKey,
      vertexai: false,
      httpOptions: { retryOptions: { attempts: 2, httpStatusCodes: [503] } },
    })
  : undefined

export async function searchCatalogueFromChat(
  questions: string[],
  signal: AbortSignal,
) {
  if (!ai) {
    throw new HTTPException(404)
  }

  const { genre: genres } = await getBookSearchOptions()
  const { action, author, ...filters } = await inferSearch(
    ai,
    questions,
    genres,
    signal,
  )

  if (action !== 'search') {
    return { kind: action }
  }

  const query: BookQuery = { ...filters, limit: 5 }

  if (author) {
    const matches = await getAuthorsByName(author)
    const name = author.toLowerCase()
    const exactMatches = matches.filter(
      (match) => match.name.toLowerCase() === name,
    )
    const [match, other] = exactMatches.length ? exactMatches : matches

    if (!match) {
      return { kind: 'results' as const, total: 0, books: [] }
    }

    if (other) {
      return { kind: 'clarify' as const }
    }

    query.authorId = match.id
  }

  const { booksRecords, booksCount } = await getBooks(query)

  return {
    kind: 'results' as const,
    total: booksCount,
    books: booksRecords.map(
      ({ id, title, author, imgUrl, rating, discountPrice }) => ({
        id,
        title,
        author,
        imgUrl,
        rating,
        discountPrice,
      }),
    ),
  }
}

async function inferSearch(
  client: GoogleGenAI,
  questions: string[],
  genres: string[],
  signal: AbortSignal,
) {
  const providerTimeout = AbortSignal.timeout(
    httpPolicy.requestTimeoutMs - TimeMs.TwoSeconds,
  )
  let finishReason: string | undefined

  try {
    const response = await client.models.generateContent({
      model: env.geminiModel,
      contents: JSON.stringify({ genres, questions }),
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseJsonSchema: chatSearchJsonSchema,
        maxOutputTokens: 256,
        abortSignal: AbortSignal.any([signal, providerTimeout]),
      },
    })

    finishReason =
      response.candidates?.[0]?.finishReason ??
      response.promptFeedback?.blockReason

    return chatSearchSchema.parse(JSON.parse(response.text ?? 'null'))
  } catch (error) {
    if (providerTimeout.aborted) {
      throw new HTTPException(504, {
        message: 'Gemini catalogue search timed out',
      })
    }

    if (error instanceof ApiError && error.status === 429) {
      log.warn('Gemini catalogue search was rate limited', {
        model: env.geminiModel,
        status: error.status,
        quotas: readGeminiQuotaViolations(error),
      })

      throw new HTTPException(429)
    }

    const diagnostic =
      error instanceof ApiError
        ? `HTTP ${error.status}`
        : error instanceof Error
          ? error.name
          : 'unknown provider error'

    throw new HTTPException(502, {
      message: `Gemini catalogue search failed: ${diagnostic}`,
      cause: {
        finishReason,
        validationIssues:
          error instanceof z.ZodError
            ? error.issues.map(({ code, path }) => ({ code, path }))
            : undefined,
      },
    })
  }
}

function readGeminiQuotaViolations(error: ApiError) {
  try {
    const body: unknown = JSON.parse(error.message)
    const result = geminiQuotaErrorSchema.safeParse(body)

    return result.data?.error.details?.flatMap(
      ({ violations }) => violations ?? [],
    )
  } catch {
    return undefined
  }
}
