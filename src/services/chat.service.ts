import { ApiError, GoogleGenAI } from '@google/genai'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { env } from '@/config/env'
import { getAuthorsByName } from '@/services/authors.service'
import { getBooks } from '@/services/books.service'
import { booksDB } from '@/repositories'
import {
  chatDecisionJsonSchema,
  chatDecisionSchema,
  type ChatMessage,
  geminiQuotaErrorSchema,
} from '@/validation/chatSchemas'
import { log } from '@/libs/logger'
import { httpPolicy } from '@/constants/http'
import { TimeMs } from '@/constants/time'
import catalogueSearchPrompt from '@/resources/prompts/catalogueSearch.txt' with { type: 'text' }
import type { BookQuery } from '@/types'
import { ChatAction } from '@/types/enums'

const systemInstruction = catalogueSearchPrompt.trimEnd()

const ai = env.geminiApiKey
  ? new GoogleGenAI({
      apiKey: env.geminiApiKey,
      vertexai: false,
      httpOptions: { retryOptions: { attempts: 2, httpStatusCodes: [503] } },
    })
  : undefined

export async function getChatReply(
  messages: ChatMessage[],
  signal: AbortSignal,
) {
  if (!ai) {
    throw new HTTPException(404)
  }

  const decision = await inferReply(ai, messages, signal)

  if (decision.action === ChatAction.Answer) {
    return { kind: decision.action, text: decision.text }
  }

  if (decision.action !== ChatAction.Search) {
    return { kind: decision.action }
  }

  const { action, author, ...filters } = decision
  const query: BookQuery = { ...filters, limit: 5 }

  if (author) {
    const matches = await getAuthorsByName(author)
    if (matches.length === 0) {
      return { kind: 'results', total: 0, books: [] }
    }

    const name = author.toLowerCase()
    const [match, other] =
      matches.length === 1
        ? matches
        : matches.filter((match) => match.name.toLowerCase() === name)

    if (!match || other) {
      return { kind: ChatAction.Clarify }
    }

    query.authorId = match.id
  }

  const { booksRecords, booksCount } = await getBooks(query)

  return {
    kind: 'results',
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

async function inferReply(
  client: GoogleGenAI,
  messages: ChatMessage[],
  signal: AbortSignal,
) {
  const providerTimeout = AbortSignal.timeout(
    httpPolicy.requestTimeoutMs - TimeMs.TwoSeconds,
  )
  const genres = await booksDB.getBookGenres()
  const abortSignal = AbortSignal.any([signal, providerTimeout])
  let finishReason: string | undefined

  try {
    abortSignal.throwIfAborted()

    const response = await client.models.generateContent({
      model: env.geminiModel,
      contents: JSON.stringify({ genres, messages }),
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseJsonSchema: chatDecisionJsonSchema,
        maxOutputTokens: 512,
        abortSignal,
      },
    })

    finishReason =
      response.candidates?.[0]?.finishReason ??
      response.promptFeedback?.blockReason

    return chatDecisionSchema.parse(JSON.parse(response.text ?? 'null'))
  } catch (error) {
    if (providerTimeout.aborted) {
      throw new HTTPException(504, {
        message: 'Gemini chat request timed out',
      })
    }

    if (error instanceof ApiError && error.status === 429) {
      log.warn('Gemini chat request was rate limited', {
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
      message: `Gemini chat request failed: ${diagnostic}`,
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
