import type { AgentSessionPromptCache } from '../../shared/agent-session/conversation-context/agent-session-context-usage'

// Astra reports cache activity but not the lifetime of the cached prefix.
const ASTRA_CACHE_TTL_SECONDS = 30 * 60

export function freehandPromptCache({
  model,
  capturedAt,
  requestedAt,
  cachedTokens,
  cacheWriteTokens,
  edited
}: {
  model: unknown
  capturedAt: number
  requestedAt?: number
  cachedTokens?: number
  cacheWriteTokens?: number
  edited: boolean
}): AgentSessionPromptCache | undefined {
  if (typeof model !== 'string' || !/(?:^|[./-])gpt-6(?:\.\d+)?-astra(?:$|[-:@])/i.test(model)) {
    return undefined
  }
  if (edited || (cachedTokens === 0 && cacheWriteTokens === 0)) {
    return { kind: 'cold', capturedAt, estimated: true }
  }
  if (
    !requestedAt ||
    requestedAt < 0 ||
    requestedAt > capturedAt ||
    requestedAt > Date.now() + ASTRA_CACHE_TTL_SECONDS * 1000 ||
    (!cachedTokens && !cacheWriteTokens)
  ) {
    return undefined
  }
  return {
    kind: 'warm',
    ttlSeconds: ASTRA_CACHE_TTL_SECONDS,
    refreshedAt: requestedAt,
    estimated: true
  }
}
