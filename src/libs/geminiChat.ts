import { GoogleGenAI } from '@google/genai'
import {
  getPartialJsonObjectFieldState,
  IncrementalJsonObjectParser,
} from 'assistant-stream/utils'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { env } from '@/config/env'
import {
  type ChatDecision,
  chatDecisionJsonSchema,
  chatDecisionSchema,
  type ChatMessage,
  type ChatRequest,
  geminiQuotaErrorSchema,
} from '@/validation/chatSchemas'
import { readChatInteractionId } from '@/utils/chat.utils'
import { httpPolicy } from '@/constants/http'
import { TimeMs } from '@/constants/time'
import catalogueSearchPrompt from '@/resources/prompts/catalogueSearch.txt' with { type: 'text' }
import type { AuthorReference } from '@/types'
import { ChatAction } from '@/types/enums'
import { log } from './logger'

const systemInstruction = catalogueSearchPrompt.trimEnd()

export type ChatTextUpdate = { event: 'text'; data: string }
export type ChatCatalogueContext = {
  genres: string[]
  authors: AuthorReference[]
}

const client = env.geminiApiKey
  ? new GoogleGenAI({ apiKey: env.geminiApiKey, vertexai: false })
  : undefined

export async function* streamGeminiDecision(
  request: ChatRequest,
  getCatalogue: () => Promise<ChatCatalogueContext>,
  signal: AbortSignal,
): AsyncGenerator<
  ChatTextUpdate,
  {
    decision: ChatDecision
    interactionId: string
    catalogue: ChatCatalogueContext
  }
> {
  if (!client) {
    throw new HTTPException(404)
  }

  const providerTimeout = AbortSignal.timeout(
    httpPolicy.requestTimeoutMs - TimeMs.TwoSeconds,
  )
  const catalogue = await getCatalogue()
  const abortSignal = AbortSignal.any([signal, providerTimeout])
  let interactionId: string | undefined
  let providerState: string | undefined
  let providerCode: string | undefined
  let parser = IncrementalJsonObjectParser.from()
  let output = ''
  let sentText = ''

  try {
    abortSignal.throwIfAborted()

    const events = await openInteraction(
      client,
      request,
      catalogue,
      abortSignal,
    )

    for await (const event of events) {
      abortSignal.throwIfAborted()
      if (event.event_type === 'interaction.completed') {
        providerState = event.interaction.status
        if (providerState === 'completed') {
          interactionId = event.interaction.id
        }

        continue
      }

      if (event.event_type === 'error') {
        providerCode = event.error?.code
        const status =
          providerCode?.toLowerCase() === 'resource_exhausted' ? 429 : 502
        throw new HTTPException(status)
      }

      if (event.event_type !== 'step.delta' || event.delta.type !== 'text') {
        continue
      }

      const delta = event.delta.text
      output += delta
      parser = parser.append(delta)

      const partial = parser.currentArgs
      if (
        partial.action !== ChatAction.Answer ||
        typeof partial.text !== 'string' ||
        getPartialJsonObjectFieldState(partial, ['action']) !== 'complete'
      ) {
        continue
      }

      const text = partial.text.trim()
      if (text.length > sentText.length && text.startsWith(sentText)) {
        const newText = text.slice(sentText.length)
        sentText = text

        yield { event: 'text', data: newText }
      }
    }

    abortSignal.throwIfAborted()

    if (!interactionId) {
      throw new Error('Gemini interaction did not complete')
    }

    return {
      interactionId,
      catalogue,
      decision: chatDecisionSchema.parse(JSON.parse(output)),
    }
  } catch (error) {
    if (signal.aborted) {
      throw new HTTPException(408)
    }

    if (providerTimeout.aborted) {
      throw new HTTPException(504, {
        message: 'Gemini chat request timed out',
      })
    }

    const status = getGeminiStatus(error)
    if (status === 429) {
      log.warn('Gemini chat request was rate limited', {
        model: env.geminiModel,
        status,
        quotas: readGeminiQuotaViolations(error),
      })

      throw new HTTPException(429)
    }

    const diagnostic =
      status !== undefined
        ? `HTTP ${status}`
        : error instanceof Error
          ? error.name
          : 'unknown provider error'

    throw new HTTPException(502, {
      message: `Gemini chat request failed: ${diagnostic}`,
      cause: {
        providerState,
        providerCode,
        validationIssues:
          error instanceof z.ZodError
            ? error.issues.map(({ code, path }) => ({ code, path }))
            : undefined,
      },
    })
  }
}

async function openInteraction(
  client: GoogleGenAI,
  { messages, continuation }: ChatRequest,
  { genres, authors }: ChatCatalogueContext,
  signal: AbortSignal,
) {
  const authorNames = authors.map(({ name }) => name)
  const start = (input: ChatMessage[], previousInteractionId?: string) =>
    client.interactions.create(
      {
        model: env.geminiModel,
        previous_interaction_id: previousInteractionId,
        input: JSON.stringify({ genres, authorNames, messages: input }),
        system_instruction: systemInstruction,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: chatDecisionJsonSchema,
        },
        generation_config: { max_output_tokens: 512 },
        store: true,
        stream: true,
        automatic_continuation: false,
      },
      {
        signal,
        retries: { strategy: 'attempt-count-backoff', maxRetries: 1 },
        retry_codes: ['503'],
      },
    )

  const previousInteractionId = continuation
    ? await readChatInteractionId(continuation.token, env.geminiModel)
    : undefined
  const input =
    previousInteractionId && continuation
      ? messages.slice(-continuation.newMessageCount)
      : messages

  signal.throwIfAborted()

  try {
    return await start(input, previousInteractionId)
  } catch (error) {
    if (!previousInteractionId || getGeminiStatus(error) !== 404) {
      throw error
    }
  }

  signal.throwIfAborted()

  return start(messages)
}

function getGeminiStatus(error: unknown) {
  if (
    error instanceof Error &&
    'status' in error &&
    typeof error.status === 'number'
  ) {
    return error.status
  }
}

function readGeminiQuotaViolations(error: unknown) {
  if (
    !(error instanceof Error) ||
    !('body' in error) ||
    typeof error.body !== 'string'
  ) {
    return undefined
  }

  try {
    const body: unknown = JSON.parse(error.body)
    const result = geminiQuotaErrorSchema.safeParse(body)

    return result.data?.error.details?.flatMap(
      ({ violations }) => violations ?? [],
    )
  } catch {
    return undefined
  }
}
