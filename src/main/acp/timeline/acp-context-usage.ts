import {
  MAX_CONTEXT_HISTORY_POINTS,
  type AgentSessionProviderUsage,
  sameAgentSessionContextUsageFacts,
  type AgentSessionContextUsage,
  type AgentSessionContextUsed
} from '../../../shared/agent-session/conversation-context/agent-session-context-usage'
import type {
  ProviderTimelineEvent,
  ProviderTimelineJoin
} from '../../native-chat/agent-session-timeline/provider-timeline-event'

import type { AcpContextDialect } from '../acp-dialects/acp-context-dialect'
import type { AcpDialectNotification } from '../acp-dialects/acp-dialect'
import type { SessionUpdate, UsageUpdate } from '../generated/acp-protocol.generated'

export class AcpContextTimeline {
  loading = false
  private window?: { tokens: number; capturedAt: number }
  private replayed?: { usage: AgentSessionContextUsage; join: ProviderTimelineJoin }
  private lastEmitted?: { turn: string | undefined; usage: AgentSessionContextUsage }
  private responded = false
  private reportsUsed = false

  constructor(private readonly promptTurn: () => string | undefined) {}

  beginLoad(hasPrompt = false): void {
    if (hasPrompt || this.loading) {
      throw new Error('ACP load overlaps a prompt or load')
    }
    this.loading = true
    this.replayed = undefined
  }

  finishLoad(): ProviderTimelineEvent[] {
    if (!this.loading) {
      return []
    }
    this.loading = false
    const replayed = this.replayed
    this.replayed = undefined
    this.lastEmitted = undefined
    return replayed ? this.update(replayed.usage, replayed.join) : []
  }

  clearEmitted(): void {
    this.lastEmitted = undefined
  }

  models(
    models: unknown,
    at: number,
    dialect: AcpContextDialect,
    join: ProviderTimelineJoin
  ): ProviderTimelineEvent[] {
    const tokens = dialect.contextWindow?.(models)
    return tokens === undefined ? [] : this.update({ window: { tokens, capturedAt: at } }, join)
  }

  /** The count some agents report with a prompt's result; it lands on the thread. */
  promptResult(
    meta: unknown,
    at: number,
    dialect: AcpContextDialect,
    thread: string
  ): ProviderTimelineEvent[] {
    const usage = dialect.promptUsage?.(meta, at)
    this.reportsUsed ||= usage?.used !== undefined
    return this.live(usage, dialect, { thread })
  }

  notification(
    extension: Pick<
      Extract<AcpDialectNotification, { disposition: 'map' }>,
      'usage' | 'responded' | 'billedUsed'
    >,
    dialect: AcpContextDialect,
    join: ProviderTimelineJoin,
    compacting: boolean
  ): ProviderTimelineEvent[] {
    const { usage } = extension
    this.responded ||= extension.responded === true
    this.reportsUsed ||= usage?.used !== undefined
    if (compacting && dialect.compactionUsageIsStale) {
      return this.update(windowUsage(usage), join)
    }
    const used = usage?.used ?? (this.reportsUsed ? undefined : extension.billedUsed)
    return this.live(used ? { ...usage, used } : usage, dialect, join)
  }

  private live(
    usage: AgentSessionContextUsage | undefined,
    dialect: AcpContextDialect,
    join: ProviderTimelineJoin
  ): ProviderTimelineEvent[] {
    // Only the used count is a seed before the first response; window changes still apply.
    const seed = dialect.usageAwaitsResponse && !this.responded
    return this.update(seed ? windowUsage(usage) : usage, join)
  }

  private withWindow(usage: AgentSessionContextUsage): AgentSessionContextUsage {
    if (usage.window && usage.window.tokens > 0) {
      this.window = usage.window
    }
    return {
      ...(usage.used ? { used: usage.used } : {}),
      ...(this.window ? { window: this.window } : {})
    }
  }

  update(
    usage: AgentSessionContextUsage | undefined,
    join: ProviderTimelineJoin
  ): ProviderTimelineEvent[] {
    if (!usage) {
      return []
    }
    const merged = this.withWindow(usage)
    if (!merged.used && !merged.window) {
      return []
    }
    // Manual compaction joins the host's turn without a provider key.
    const turn = join.turn ?? this.promptTurn()
    if (
      this.lastEmitted &&
      this.lastEmitted.turn === turn &&
      sameAgentSessionContextUsageFacts(this.lastEmitted.usage, merged)
    ) {
      return []
    }
    const previous = this.lastEmitted?.usage.used
    const next = merged.used
    if (
      turn &&
      this.lastEmitted?.turn === turn &&
      previous?.kind === 'estimate' &&
      previous.provider &&
      next?.kind === 'estimate' &&
      next.provider
    ) {
      // A turn revision replaces its predecessor, including during a live tool loop.
      const readings = [...previous.provider.readings, ...next.provider.readings].slice(
        -MAX_CONTEXT_HISTORY_POINTS
      )
      merged.used = { ...next, provider: { ...next.provider, readings } }
    }
    this.lastEmitted = { turn, usage: merged }
    return [{ type: 'context.usage', usage: merged, join }]
  }

  /** Preserve the original request clock rather than refreshing the cache on replay. */
  history(
    dialect: AcpContextDialect,
    update: SessionUpdate | undefined,
    usage: AgentSessionContextUsage | undefined,
    at: number,
    join: ProviderTimelineJoin
  ): ProviderTimelineEvent[] {
    const windowUpdate =
      update?.sessionUpdate === 'usage_update' ? acpWindowUsage(update, at, dialect) : undefined
    const next = usage && windowUpdate ? { ...usage, ...windowUpdate } : (windowUpdate ?? usage)
    if (!next) {
      return []
    }
    const sanitized = this.withWindow(next)
    if (!sanitized.used && !sanitized.window) {
      return []
    }
    if (this.loading) {
      // Coalesce replayed readings in memory so long session/load streams never overflow the sink or clobber live state on abort.
      this.replayed = {
        usage: {
          ...this.replayed?.usage,
          ...sanitized,
          ...(this.window ? { window: this.window } : {})
        },
        join
      }
      return []
    }
    if (sanitized.used?.kind === 'percentage' && !sanitized.window) {
      return []
    }
    return this.update(sanitized, join)
  }
}

export function acpWindowUsage(
  update: UsageUpdate,
  at: number,
  dialect: AcpContextDialect
): AgentSessionContextUsage {
  const { capturedAt = at, provider } = dialect.usageMetadata?.(update) ?? {}
  return {
    window: { tokens: update.size, capturedAt },
    used: acpUsedEstimate(update.used, capturedAt, provider)
  }
}

export function acpUsedEstimate(
  tokens: number,
  at: number,
  provider?: AgentSessionProviderUsage
): AgentSessionContextUsed {
  return {
    kind: 'estimate',
    capturedAt: at,
    ...(provider ? { provider } : {}),
    usage: {
      inputTokens: tokens,
      cacheReadInputTokens: 0,
      cacheCreationInputTokens: 0,
      outputTokens: 0
    }
  }
}

function windowUsage(
  usage: AgentSessionContextUsage | undefined
): AgentSessionContextUsage | undefined {
  return usage?.window ? { window: usage.window } : undefined
}
