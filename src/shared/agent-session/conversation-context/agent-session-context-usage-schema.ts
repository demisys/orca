// Bound replayed context facts to what live writers can produce.

import * as z from 'zod'
import {
  MAX_CONTEXT_CATEGORIES,
  MAX_CONTEXT_HISTORY_POINTS,
  MAX_CONTEXT_CATEGORY_NAME_CHARS,
  MAX_CONTEXT_MODEL_ID_CHARS,
  type AgentSessionContextUsage
} from './agent-session-context-usage'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

const TokenCount = lazyZodSchema(() => z.number().finite().nonnegative())
const WindowTokens = lazyZodSchema(() => z.number().finite().positive())
const CapturedAt = lazyZodSchema(() => z.number().finite())
const ModelId = lazyZodSchema(() => z.string().min(1).max(MAX_CONTEXT_MODEL_ID_CHARS))

const TokenUsage = lazyZodSchema(() =>
  z.object({
    inputTokens: TokenCount,
    cacheCreationInputTokens: TokenCount,
    cacheReadInputTokens: TokenCount,
    outputTokens: TokenCount
  })
)

const PromptCache = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('warm'),
      ttlSeconds: z.number().finite().positive(),
      refreshedAt: CapturedAt,
      estimated: z.literal(true).optional()
    }),
    z.object({
      kind: z.literal('cold'),
      capturedAt: CapturedAt,
      estimated: z.literal(true).optional()
    })
  ])
)

const Used = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('report'),
      model: ModelId,
      usedTokens: TokenCount,
      windowTokens: WindowTokens,
      percentage: z.number().finite(),
      autoCompactAtTokens: TokenCount.optional(),
      categories: z
        .array(
          z.object({
            name: z.string().min(1).max(MAX_CONTEXT_CATEGORY_NAME_CHARS),
            tokens: TokenCount,
            deferred: z.literal(true).optional()
          })
        )
        .max(MAX_CONTEXT_CATEGORIES),
      capturedAt: CapturedAt
    }),
    z.object({
      kind: z.literal('estimate'),
      usage: TokenUsage,
      capturedAt: CapturedAt,
      provider: z
        .object({
          readings: z
            .array(
              z.object({
                turn: z.int().nonnegative(),
                usedTokens: z.int().nonnegative(),
                change: z.enum(['compaction', 'trim']).optional(),
                tokensBefore: z.int().nonnegative().optional()
              })
            )
            .min(1)
            .max(MAX_CONTEXT_HISTORY_POINTS),
          promptCache: PromptCache.optional()
        })
        .optional()
    }),
    z.object({
      kind: z.literal('percentage'),
      percentage: z.number().finite().nonnegative(),
      capturedAt: CapturedAt
    }),
    z.object({ kind: z.literal('unknown'), capturedAt: CapturedAt })
  ])
)

export const AgentSessionContextUsageSchema = lazyZodSchema(() =>
  z.object({
    window: z.object({ tokens: WindowTokens, capturedAt: CapturedAt }).optional(),
    used: Used.optional(),
    promptCache: PromptCache.optional()
  })
)

export function isAdmissibleAgentSessionContextUsage(
  value: unknown
): value is AgentSessionContextUsage {
  return AgentSessionContextUsageSchema.validate(value)
}

type Admits<T extends true> = T
export type CanonicalContextUsageIsAdmissible = Admits<
  AgentSessionContextUsage extends z.input<typeof AgentSessionContextUsageSchema> ? true : false
>
