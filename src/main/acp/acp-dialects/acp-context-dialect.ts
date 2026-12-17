import type {
  AgentSessionContextUsage,
  AgentSessionProviderUsage
} from '../../../shared/agent-session/conversation-context/agent-session-context-usage'
import type { UsageUpdate } from '../generated/acp-protocol.generated'

export type AcpContextDialect = {
  contextWindow?(models: unknown): number | undefined
  /** Provider timing for a standard usage_update, including replayed readings. */
  usageMetadata?(
    update: UsageUpdate
  ): { capturedAt: number; provider: AgentSessionProviderUsage } | undefined
  /** Context the agent reports in the prompt result's `_meta`. */
  promptUsage?(meta: unknown, at: number): AgentSessionContextUsage | undefined
  /** The used count omits the system prompt until the session's first model response. */
  usageAwaitsResponse?: true
  /** Usage reported during compaction measures the summarization request, not the compacted context. */
  compactionUsageIsStale?: true
}
