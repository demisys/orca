import { MAX_CONTEXT_HISTORY_POINTS } from '../../../../shared/agent-session/conversation-context/agent-session-context-usage'
import {
  providerContextHistory,
  type AgentSessionContextHistory
} from '../../../../shared/agent-session/conversation-context/agent-session-context-history'
import type { AgentSessionConversationView } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { structuredAgentSessionThreadGoalReport } from '../operations/structured-agent-session-thread-goal'
import type { AgentSessionJournalReads } from '../../agent-session-journal/journal-reads'
import type { StructuredAgentDefinition } from '../providers/structured-agent-definition'

function hasHistoryGap(rows: AgentSessionContextHistory['rows']): boolean {
  const readings = rows
    .flatMap(({ used }) => (used?.kind === 'estimate' ? (used.provider?.readings ?? []) : []))
    .slice(-MAX_CONTEXT_HISTORY_POINTS)
  return (
    (readings.length < MAX_CONTEXT_HISTORY_POINTS &&
      (readings[0]?.turn > 1 || readings[0]?.change !== undefined)) ||
    readings.some((point, i) => i > 0 && point.turn > readings[i - 1].turn + 1)
  )
}

async function readUsage(
  reads: AgentSessionJournalReads,
  definition: StructuredAgentDefinition | null,
  source: AgentSessionConversationView | null | undefined
) {
  const fallback = definition?.readContextUsage
  if (!fallback) {
    return definition?.capabilities.contextUsage ? reads.contextUsage() : undefined
  }
  const journal = await reads.contextUsage({ requireWindow: true })
  const { used } = journal.current
  const latest = used?.kind === 'estimate' ? used.provider?.readings.at(-1) : undefined
  if (!latest) {
    // A standard usage_update supplies both facts, even without the optional metadata. Legacy receipts do not.
    if (used?.kind === 'estimate' && journal.current.window?.capturedAt === used.capturedAt) {
      return journal
    }
    const external = source ? await fallback(source) : undefined
    return { ...(external ?? journal), refreshWhileRunning: true as const }
  }
  const rows = journal.journalHistory?.rows.filter((row) => !row.compaction) ?? []
  const unmeasured = !rows.at(-1)?.used
  if (source && (unmeasured || hasHistoryGap(rows))) {
    const external = await fallback(source)
    const last = external?.history?.at(-1)
    if (external && last) {
      // A newer model call with no ACP frame can follow a downgrade. Journal timestamps alone are approximate.
      if (unmeasured && last.turn > latest.turn) {
        const history = providerContextHistory(
          [],
          journal.journalHistory,
          external.current,
          external.history
        )
        return {
          ...external,
          history: history ?? external.history,
          refreshWhileRunning: true as const
        }
      }
      return {
        ...journal,
        history: external.history,
        ...(unmeasured ? { refreshWhileRunning: true as const } : {})
      }
    }
  }
  return journal
}

export async function readStructuredSessionContext(
  reads: AgentSessionJournalReads,
  definition: StructuredAgentDefinition | null,
  conversation: () => AgentSessionConversationView | null
) {
  const source = definition?.readContextUsage && conversation()
  const [floor, goalSource, usage] = await Promise.all([
    reads.contextFloor(),
    reads.threadGoalSource(),
    readUsage(reads, definition, source)
  ])
  // The model, permission mode, rewind phase or provider session can change during the read.
  const record = conversation()
  const sameSession =
    source &&
    record &&
    source.currentFence === record.currentFence &&
    source.providerHandleChain.at(-1)?.linkId === record.providerHandleChain.at(-1)?.linkId &&
    source.providerContextBoundary?.operationId === record.providerContextBoundary?.operationId
  const readings =
    definition?.readContextUsage && !sameSession
      ? { current: {}, refreshWhileRunning: true as const }
      : usage
  const contextFloor = floor ? { contextFloor: floor } : {}
  return {
    record,
    sessionContext: {
      ...structuredAgentSessionThreadGoalReport(
        definition?.capabilities.threadGoal === true,
        goalSource,
        { ...contextFloor, afterFence: record?.providerContextBoundary?.afterFence }
      ),
      ...(readings ? { contextUsage: { ...readings, ...contextFloor } } : {})
    }
  }
}
